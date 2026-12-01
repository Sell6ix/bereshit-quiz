import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { io, type Socket } from 'socket.io-client';
import type { HostState, PlayerState } from '../../shared/protocol';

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

  for (let q = 0; q < 7; q++) {
    const questionP = until<HostState>(host, 'host:state', (s) => s.phase === 'question');
    const playerQ = until<PlayerState>(players[0], 'player:state', (s) => s.phase === 'question');
    if (q === 0) assert.ok((await call(host, 'host:start')).ok);
    const hq = await questionP;
    const pq = await playerQ;
    assert.equal(pq.question!.text, hq.question!.text);
    const correct = [0, 1, 2, 1, 0, 3, 1][q];
    const resultsP = until<HostState>(host, 'host:state', (s) => s.phase === 'results');
    await call(players[0], 'player:answer', { index: correct });
    await call(players[1], 'player:answer', { index: (correct + 1) % 4 });
    await call(players[2], 'player:answer', { index: correct });
    const res = await resultsP;
    assert.equal(res.results!.correct, correct);
    if (q < 6) {
      assert.ok((await call(host, 'host:next')).ok); // leaderboard
    }
    const revealP = until<HostState>(host, 'host:state', (s) => s.phase === 'reveal');
    assert.ok((await call(host, 'host:next')).ok);
    const rev = await revealP;
    assert.equal(rev.stage, q + 1);
    if (q < 6) await call(host, 'host:next'); // next intro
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
  assert.equal(podium.questionStats!.length, 7);

  for (const s of [host, ...players]) s.disconnect();
});
