import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io, type Socket } from 'socket.io-client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HostState, PlayerState, Quiz } from '../../shared/protocol';

const PORT = 3999;
const URL = `http://localhost:${PORT}`;
const server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
  env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'],
});
after(() => server.kill());

const ready = new Promise<void>((res) => server.stdout!.on('data', (d) => String(d).includes('listening') && res()));
const connect = () => new Promise<Socket>((res) => { const s = io(URL, { transports: ['websocket'] }); s.on('connect', () => res(s)); });
const call = <T = any>(s: Socket, ev: string, ...args: unknown[]) => s.timeout(3000).emitWithAck(ev, ...args) as Promise<T>;
const until = <T>(s: Socket, ev: string, pred: (x: T) => boolean) =>
  new Promise<T>((res, rej) => {
    const t = setTimeout(() => rej(new Error('timeout waiting for ' + ev)), 8000);
    const h = (x: T) => { if (pred(x)) { clearTimeout(t); s.off(ev, h); res(x); } };
    s.on(ev, h);
  });

test('a whole game over sockets', async () => {
  await ready;
  const health = await fetch(URL + '/healthz').then((r) => r.json());
  assert.equal(health.ok, true);

  const host = await connect();
  const list = await call(host, 'quiz:list');
  assert.equal(list.quizzes[0].id, 'bereshit');
  const created = await call(host, 'host:create', {
    quizId: 'bereshit',
    settings: { shuffleAnswers: false, showQuestionOnDevices: true, friendlyNicknames: false, unlimitedTime: false },
  });
  assert.ok(created.ok);

  const bad = await call(await connect(), 'player:join', { pin: '000000', nickname: 'x', avatar: 'sun' });
  assert.equal(bad.ok, false);

  const players: Socket[] = [];
  const ids: { playerId: string; token: string }[] = [];
  for (const [nick, av] of [['נועה', 'sun'], ['איתי', 'lion'], ['תמר', 'fish']] as const) {
    const s = await connect();
    const r = await call(s, 'player:join', { pin: created.pin, nickname: nick, avatar: av });
    assert.ok(r.ok, JSON.stringify(r));
    players.push(s); ids.push(r);
  }

  // reconnect: player 3 drops and resumes with its token
  players[2].disconnect();
  const p3 = await connect();
  assert.ok((await call(p3, 'player:resume', { pin: created.pin, ...ids[2] })).ok);
  players[2] = p3;

  const quiz = JSON.parse(readFileSync(join(__dirname, '../quizzes/bereshit.json'), 'utf8')) as Quiz;
  const total = quiz.questions.length;
  for (let q = 0; q < total; q++) {
    const src = quiz.questions[q];
    const questionP = until<HostState>(host, 'host:state', (s) => s.phase === 'question');
    const playerQ = until<PlayerState>(players[0], 'player:state', (s) => s.phase === 'question');
    if (q === 0) assert.ok((await call(host, 'host:start')).ok);
    const hq = await questionP;
    const pq = await playerQ;
    assert.equal(pq.question!.text, hq.question!.text);
    const shown = hq.question!.answers;
    // build the right and a wrong answer from the quiz file, in the order the server shows them
    let right: object, wrong: object;
    if (src.type === 'order') {
      const order = src.answers.map((a) => shown.indexOf(a));
      right = { order };
      wrong = { order: [...order].reverse() };
    } else {
      const idx = shown.indexOf(src.answers[src.correct!]);
      right = { index: idx };
      wrong = { index: (idx + 1) % shown.length };
    }
    const resultsP = until<HostState>(host, 'host:state', (s) => s.phase === 'results');
    assert.ok((await call(players[0], 'player:answer', right)).ok);
    assert.ok((await call(players[1], 'player:answer', wrong)).ok);
    assert.ok((await call(players[2], 'player:answer', right)).ok);
    const res = await resultsP;
    if (src.type === 'order') assert.deepEqual(res.results!.counts, [2, 1]);
    else assert.equal(shown[res.results!.correct], src.answers[src.correct!]);

    const last = q === total - 1;
    if (!last) {
      assert.ok((await call(host, 'host:next')).ok); // leaderboard
    }
    if (src.reveal) {
      const revealP = until<HostState>(host, 'host:state', (s) => s.phase === 'reveal');
      assert.ok((await call(host, 'host:next')).ok);
      const rev = await revealP;
      assert.equal(rev.stage, src.reveal.stage);
    }
    if (!last) {
      const introP = until<HostState>(host, 'host:state', (s) => s.phase === 'intro');
      await call(host, 'host:next');
      await introP;
    }
  }
  const podiumP = until<HostState>(host, 'host:state', (s) => s.phase === 'podium');
  const finalP = until<PlayerState>(players[1], 'player:state', (s) => s.phase === 'podium');
  await call(host, 'host:next');
  const podium = await podiumP;
  const final = await finalP;
  assert.equal(podium.podium!.length, 3);
  assert.notEqual(podium.podium![2].nickname, 'נועה');
  assert.equal(final.final!.rank, 3);
  assert.equal(final.final!.correctCount, 0);
  assert.equal(podium.questionStats!.length, quiz.questions.length);
  assert.equal(podium.stage, 8);

  for (const s of [host, ...players]) s.disconnect();
});

test('a double "next" from the same screen moves only one step', async () => {
  await ready;
  const host = await connect();
  const created = await call(host, 'host:create', {
    quizId: 'bereshit',
    settings: { shuffleAnswers: false, showQuestionOnDevices: true, friendlyNicknames: false, unlimitedTime: false },
  });
  const p = await connect();
  await call(p, 'player:join', { pin: created.pin, nickname: 'x', avatar: 'sun' });
  const qP = until<HostState>(host, 'host:state', (s) => s.phase === 'question');
  await call(host, 'host:start');
  await qP;
  await call(host, 'host:skip', { from: 'question', q: 0 });
  // two presses on the results screen, as a double click would send
  const [a, b] = await Promise.all([
    call(host, 'host:next', { from: 'results', q: 0 }),
    call(host, 'host:next', { from: 'results', q: 0 }),
  ]);
  assert.ok(a.ok && b.ok);
  assert.equal([a, b].filter((r) => r.ignored).length, 1);
  const st = await new Promise<HostState>((res) => { host.once('host:state', res); host.emit('host:resume', { pin: created.pin, hostToken: created.hostToken }, () => undefined); });
  assert.equal(st.phase, 'leaderboard'); // not skipped past it to the reveal screen
  // old clients that send no step still work
  assert.ok((await call(host, 'host:next')).ok);
  host.disconnect(); p.disconnect();
});
