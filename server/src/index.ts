import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { AVATARS, DEFAULT_SETTINGS, type ClientToServer, type HostStep, type ServerToClient } from '../../shared/protocol';
import { apiRouter, QuizStore, saveReport } from './api';
import { verifySession } from './auth';
import { openDb, type Db } from './db';
import { Game, type NotifyTarget } from './game';
import { loadQuizzes, summarize } from './quizzes';

const PORT = Number(process.env.PORT ?? 3000);
// server package root (works both from src/ with tsx and from dist/server/src/ after build)
const ROOT = (() => {
  let dir = __dirname;
  while (!existsSync(join(dir, 'package.json')) && dir !== resolve(dir, '..')) dir = resolve(dir, '..');
  return dir;
})();
const QUIZ_DIR = process.env.QUIZ_DIR ?? join(ROOT, 'quizzes');
const CLIENT_DIST = process.env.CLIENT_DIST ?? resolve(ROOT, '../client/dist/client/browser');
const MAX_GAMES = Number(process.env.MAX_GAMES ?? 500);
const IDLE_MS = 2 * 60 * 60 * 1000; // a game with no activity for 2h is removed
const CORS_ORIGIN = process.env.CORS_ORIGIN; // only needed when client is served from another origin (ng serve)

const quizzes = loadQuizzes(QUIZ_DIR);
const games = new Map<string, Game>();
// set in start(), before the server accepts connections
let db: Db | null = null;
let store = new QuizStore(quizzes, null);
let api: express.Router | null = null;

/* ------------------------------ http ------------------------------ */

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression());
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // accounts.google.com: the "Sign in with Google" button
        scriptSrc: ["'self'", 'https://accounts.google.com/gsi/client'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://accounts.google.com/gsi/style'],
        frameSrc: ['https://accounts.google.com/gsi/'],
        fontSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https://*.googleusercontent.com'],
        connectSrc: ["'self'", 'ws:', 'wss:', 'https://accounts.google.com/gsi/'],
        // the hosting platform terminates TLS; keep plain http working for local/LAN play
        upgradeInsecureRequests: null,
      },
    },
  }),
);
app.get('/healthz', (_req, res) => {
  res.json({ ok: true, games: games.size, db: !!db });
});
app.use('/api', (req, res, next) => (api ? api(req, res, next) : res.status(503).json({ error: 'השרת עולה…' })));

if (existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST, { maxAge: '1h', index: false }));
  // SPA fallback: every other GET returns index.html so Angular routing works on refresh
  app.get(/^(?!\/socket\.io|\/api\/).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(CLIENT_DIST, 'index.html'));
  });
} else {
  console.warn(`Client build not found at ${CLIENT_DIST} — only the socket API is served.`);
}

const httpServer = createServer(app);
const io = new Server<ClientToServer, ServerToClient>(httpServer, {
  cors: CORS_ORIGIN ? { origin: CORS_ORIGIN } : undefined,
  maxHttpBufferSize: 16 * 1024,
  pingInterval: 10_000,
  pingTimeout: 8_000,
});

/* ------------------------------ broadcast ------------------------------ */

const hostRoom = (pin: string) => `host:${pin}`;
const playerRoom = (id: string) => `player:${id}`;

function push(game: Game, target: NotifyTarget) {
  io.to(hostRoom(game.pin)).emit('host:state', game.hostState());
  const ids = 'all' in target ? game.playerIds() : [target.playerId];
  for (const id of ids) {
    const s = game.playerState(id);
    if (s) io.to(playerRoom(id)).emit('player:state', s);
  }
}

function newPin(): string {
  for (let i = 0; i < 50; i++) {
    const pin = String(Math.floor(100000 + Math.random() * 900000));
    if (!games.has(pin)) return pin;
  }
  throw new Error('no free pin');
}

function endGame(game: Game) {
  game.dispose();
  games.delete(game.pin);
  io.to(hostRoom(game.pin)).emit('game:ended');
  for (const id of game.playerIds()) io.to(playerRoom(id)).emit('game:ended');
}

setInterval(() => {
  const now = Date.now();
  for (const g of games.values()) if (now - g.lastActivity > IDLE_MS) endGame(g);
}, 60_000).unref();

/* ------------------------------ sockets ------------------------------ */

const settingsSchema = z.object({
  shuffleAnswers: z.boolean(),
  showQuestionOnDevices: z.boolean(),
  friendlyNicknames: z.boolean(),
  unlimitedTime: z.boolean(),
});
const pinSchema = z.string().regex(/^\d{6}$/);
const avatarSchema = z.enum(AVATARS);

type Role = { kind: 'none' } | { kind: 'host'; pin: string } | { kind: 'player'; pin: string; playerId: string };
type Cb = ((res: { ok: false; error: string } | ({ ok: true } & Record<string, unknown>)) => void) | undefined;

const fail = (cb: Cb, error: string) => (typeof cb === 'function' ? cb({ ok: false, error }) : undefined);
const done = (cb: Cb, extra: Record<string, unknown> = {}) => (typeof cb === 'function' ? cb({ ok: true, ...extra }) : undefined);

/*
 * Guessing PINs: a socket can simply reconnect to dodge the per-socket limit,
 * so wrong PINs are also counted per IP. A whole class often shares one school IP,
 * so the limit is generous: 60 misses in a minute → wait a minute.
 */
const JOIN_FAIL_LIMIT = Number(process.env.JOIN_FAIL_LIMIT ?? 60);
const JOIN_FAIL_WINDOW_MS = 60_000;
const joinFails = new Map<string, { count: number; resetAt: number }>();

function clientIp(socket: Socket): string {
  // behind Render/Fly the real address is the first entry of X-Forwarded-For
  const fwd = socket.handshake.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return first || socket.handshake.address;
}

function joinBlocked(ip: string): boolean {
  const e = joinFails.get(ip);
  return !!e && e.resetAt > Date.now() && e.count >= JOIN_FAIL_LIMIT;
}

function recordJoinFail(ip: string) {
  const now = Date.now();
  const e = joinFails.get(ip);
  if (!e || e.resetAt <= now) joinFails.set(ip, { count: 1, resetAt: now + JOIN_FAIL_WINDOW_MS });
  else e.count++;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, e] of joinFails) if (e.resetAt <= now) joinFails.delete(ip);
}, JOIN_FAIL_WINDOW_MS).unref();

// a signed-in teacher sends its session token; players and guests connect without one
io.use((socket, next) => {
  socket.data.teacherId = verifySession(socket.handshake.auth?.token) ?? null;
  next();
});

io.on('connection', (socket: Socket<ClientToServer, ServerToClient>) => {
  let role: Role = { kind: 'none' };
  const teacherId: string | null = socket.data.teacherId ?? null;
  const ip = clientIp(socket);

  // very small per-socket rate limit: 30 events per 5 s
  let budget = 30;
  const refill = setInterval(() => (budget = 30), 5000);
  socket.use((_packet, next) => (budget-- > 0 ? next() : next(new Error('rate limited'))));

  const hostGame = (): Game | undefined => (role.kind === 'host' ? games.get(role.pin) : undefined);
  const playerGame = () => (role.kind === 'player' ? games.get(role.pin) : undefined);

  socket.on('quiz:list', async (cb) => {
    const own = teacherId ? await store.ownedBy(teacherId).catch(() => []) : [];
    done(cb as Cb, {
      quizzes: [...own.map((q) => ({ ...summarize(q), own: true })), ...store.builtIn().map(summarize)],
    });
  });

  socket.on('host:create', async (p, cb) => {
    const found = await store.get(String(p?.quizId)).catch(() => null);
    if (!found || (found.ownerId && found.ownerId !== teacherId)) return fail(cb as Cb, 'החידון לא נמצא');
    const quiz = found.quiz;
    const settings = settingsSchema.safeParse(p?.settings ?? DEFAULT_SETTINGS);
    if (!settings.success) return fail(cb as Cb, 'הגדרות לא תקינות');
    if (games.size >= MAX_GAMES) return fail(cb as Cb, 'השרת עמוס, נסו שוב בעוד דקה');

    const pin = newPin();
    const game = new Game(pin, quiz, settings.data, (t) => push(game, t), (final) => {
      // signed-in teachers get the report saved to "my reports"
      if (!db || !teacherId || !final.report) return;
      saveReport(db, teacherId, quiz.title, {
        quizId: quiz.id, players: final.report, questions: final.questionStats ?? [],
      }).catch((e) => console.error('could not save report', e));
    });
    games.set(pin, game);
    role = { kind: 'host', pin };
    socket.join(hostRoom(pin));
    done(cb as Cb, { pin, hostToken: game.hostToken });
    push(game, { all: true });
  });

  socket.on('host:resume', (p, cb) => {
    const game = games.get(String(p?.pin));
    if (!game || game.hostToken !== p?.hostToken) return fail(cb as Cb, 'המשחק לא נמצא');
    role = { kind: 'host', pin: game.pin };
    socket.join(hostRoom(game.pin));
    done(cb as Cb);
    socket.emit('host:state', game.hostState());
  });

  socket.on('host:start', (cb) => {
    const g = hostGame();
    if (!g) return fail(cb, 'אין משחק');
    const err = g.start();
    return err ? fail(cb, err) : done(cb);
  });

  /** (step, cb) or just (cb) from older clients */
  const args = (p: unknown, cb: unknown): [HostStep, Cb] =>
    typeof p === 'function' ? [{}, p as Cb] : [(p ?? {}) as HostStep, cb as Cb];

  socket.on('host:next', (p, c) => {
    const [step, cb] = args(p, c);
    const g = hostGame();
    if (!g) return fail(cb, 'אין משחק');
    // pressed on a screen that has already moved on (double click, key + click, slow network): ignore
    if (!g.isAt(step)) return done(cb, { ignored: true });
    const err = g.next();
    return err ? fail(cb, err) : done(cb);
  });

  socket.on('host:skip', (p, c) => {
    const [step, cb] = args(p, c);
    const g = hostGame();
    if (!g) return fail(cb, 'אין משחק');
    if (!g.isAt(step)) return done(cb, { ignored: true });
    if (g.phase !== 'question' && g.phase !== 'intro') return fail(cb, 'אין מה לדלג');
    g.next();
    done(cb);
  });

  socket.on('host:kick', (p, cb) => {
    const g = hostGame();
    if (!g) return fail(cb, 'אין משחק');
    const id = String(p?.playerId);
    if (!g.kick(id)) return fail(cb, 'שחקן לא נמצא');
    io.to(playerRoom(id)).emit('player:kicked');
    io.in(playerRoom(id)).socketsLeave(playerRoom(id));
    done(cb);
  });

  socket.on('host:end', (cb) => {
    const g = hostGame();
    if (!g) return fail(cb, 'אין משחק');
    endGame(g);
    done(cb);
  });

  socket.on('player:join', (p, cb) => {
    const pin = pinSchema.safeParse(p?.pin);
    const avatar = avatarSchema.safeParse(p?.avatar);
    if (!pin.success) return fail(cb as Cb, 'קוד המשחק צריך להיות 6 ספרות');
    if (!avatar.success) return fail(cb as Cb, 'דמות לא תקינה');
    if (joinBlocked(ip)) return fail(cb as Cb, 'יותר מדי ניסיונות. נסו שוב בעוד דקה');
    const game = games.get(pin.data);
    if (!game) {
      recordJoinFail(ip);
      return fail(cb as Cb, 'לא מצאנו משחק עם הקוד הזה');
    }
    if (role.kind === 'player') leavePlayer();

    const res = game.addPlayer(String(p?.nickname ?? ''), avatar.data);
    if (typeof res === 'string') return fail(cb as Cb, res);
    role = { kind: 'player', pin: game.pin, playerId: res.id };
    socket.join(playerRoom(res.id));
    done(cb as Cb, { playerId: res.id, token: res.token });
    socket.emit('player:state', game.playerState(res.id)!);
  });

  socket.on('player:resume', (p, cb) => {
    if (joinBlocked(ip)) return fail(cb as Cb, 'יותר מדי ניסיונות. נסו שוב בעוד דקה');
    const game = games.get(String(p?.pin));
    const player = game?.getPlayer(String(p?.playerId), String(p?.token));
    if (!game || !player) {
      recordJoinFail(ip);
      return fail(cb as Cb, 'המשחק לא נמצא');
    }
    role = { kind: 'player', pin: game.pin, playerId: player.id };
    socket.join(playerRoom(player.id));
    game.setConnected(player.id, true);
    done(cb as Cb);
    socket.emit('player:state', game.playerState(player.id)!);
  });

  socket.on('player:avatar', (p, cb) => {
    const g = playerGame();
    const avatar = avatarSchema.safeParse(p?.avatar);
    if (!g || role.kind !== 'player' || !avatar.success) return fail(cb, 'לא ניתן להחליף דמות');
    g.setAvatar(role.playerId, avatar.data);
    done(cb);
  });

  socket.on('player:answer', (p, cb) => {
    const g = playerGame();
    if (!g || role.kind !== 'player') return fail(cb, 'אין משחק');
    const err = g.answer(role.playerId, { index: p?.index, order: p?.order });
    return err ? fail(cb, err) : done(cb);
  });

  function leavePlayer() {
    if (role.kind !== 'player') return;
    const g = games.get(role.pin);
    socket.leave(playerRoom(role.playerId));
    // another tab of the same player may still be connected
    const stillHere = io.sockets.adapter.rooms.get(playerRoom(role.playerId))?.size ?? 0;
    if (g && stillHere === 0) g.setConnected(role.playerId, false);
  }

  socket.on('disconnect', () => {
    clearInterval(refill);
    leavePlayer();
  });
});

async function start() {
  db = await openDb();
  store = new QuizStore(quizzes, db);
  api = apiRouter(db, store);
  httpServer.listen(PORT, () => {
    console.log(`Bereshit quiz listening on http://localhost:${PORT} (${quizzes.size} quiz(zes) loaded, database: ${db ? 'on' : 'off'})`);
  });
}

start().catch((e) => {
  console.error('Failed to start', e);
  process.exit(1);
});
