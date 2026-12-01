import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, scoreFor, cleanNick } from '../src/game';
import { DEFAULT_SETTINGS, type Quiz } from '../../shared/protocol';

const quiz: Quiz = {
  id: 't', title: 'T',
  questions: [
    { text: 'q1', answers: ['a', 'b'], correct: 0, reveal: { stage: 1, verse: 'v1', label: 'l1' } },
    { text: 'q2', answers: ['a', 'b', 'c'], correct: 2, points: 2, reveal: { stage: 2, verse: 'v2', label: 'l2' } },
  ],
};
const settings = { ...DEFAULT_SETTINGS, shuffleAnswers: false };

test('scoring', () => {
  assert.equal(scoreFor(0, 20, 1, 1), 1000);
  assert.equal(scoreFor(20000, 20, 1, 1), 500);
  assert.equal(scoreFor(10000, 20, 2, 1), 1500);
  assert.equal(scoreFor(0, 20, 1, 3), 1200);
  assert.equal(scoreFor(0, 20, 0, 3), 0);
  assert.equal(scoreFor(99999, null, 1, 1), 1000);
});

test('nickname cleaning', () => {
  assert.equal(cleanNick('  <b>נועה</b>  '), 'bנועה/b');
  assert.equal(cleanNick('a'.repeat(40)).length, 16);
});

test('full flow with reveal stages', () => {
  const g = new Game('123456', quiz, settings, () => {});
  const a = g.addPlayer('נועה', 'sun'); const b = g.addPlayer('איתי', 'lion');
  assert.ok(typeof a !== 'string' && typeof b !== 'string');
  assert.equal(g.addPlayer('נועה', 'fish'), 'הכינוי הזה כבר תפוס');
  assert.equal(g.start(), null);
  assert.equal(g.phase, 'intro');
  g.next(); assert.equal(g.phase, 'question');
  assert.equal(g.answer(a.id, { index: 0 }), null);
  assert.equal(g.answer(a.id, { index: 1 }), 'כבר ענית');
  assert.equal(g.playerState(a.id)!.myAnswer, 0);
  g.answer(b.id, { index: 1 }); // everybody answered -> results
  assert.equal(g.phase, 'results');
  assert.deepEqual(g.hostState().results, { counts: [1, 1], correct: 0 });
  assert.ok(g.playerState(a.id)!.lastResult!.correct);
  assert.equal(g.playerState(b.id)!.lastResult!.points, 0);
  g.next(); assert.equal(g.phase, 'leaderboard');
  assert.equal(g.hostState().leaderboard![0].nickname, 'נועה');
  g.next(); assert.equal(g.phase, 'reveal');
  assert.equal(g.hostState().stage, 1);
  g.next(); assert.equal(g.phase, 'intro');
  assert.equal(g.hostState().question!.index, 1);
  g.next(); g.next(); // skip question with no answers
  assert.equal(g.phase, 'results');
  g.next(); assert.equal(g.phase, 'reveal'); // last question: results -> reveal
  assert.equal(g.hostState().stage, 2);
  g.next(); assert.equal(g.phase, 'podium');
  const hs = g.hostState();
  assert.equal(hs.podium![0].nickname, 'נועה');
  assert.equal(hs.questionStats![0].correctPct, 50);
  assert.equal(g.playerState(b.id)!.final!.rank, 2);
  g.dispose();
});

test('disconnected players are not waited for', () => {
  const g = new Game('111111', quiz, settings, () => {});
  const a = g.addPlayer('a', 'sun'); const b = g.addPlayer('b', 'moon');
  if (typeof a === 'string' || typeof b === 'string') throw new Error();
  g.start(); g.next();
  g.setConnected(b.id, false);
  g.answer(a.id, { index: 0 });
  assert.equal(g.phase, 'results');
  g.dispose();
});

test('friendly nicknames and shuffle keep the right answer', () => {
  const g = new Game('222222', quiz, { ...DEFAULT_SETTINGS, friendlyNicknames: true, shuffleAnswers: true }, () => {});
  const p = g.addPlayer('anything', 'fish');
  if (typeof p === 'string') throw new Error(p);
  assert.match(p.nickname, /^דג /);
  g.start(); g.next();
  const q = g.hostState().question!;
  const right = q.answers.indexOf('c') >= 0 ? -1 : q.answers.indexOf('a');
  g.answer(p.id, { index: right });
  assert.ok(g.playerState(p.id)!.lastResult!.correct);
  g.dispose();
});

test('a dropped player can come back with the same nickname', () => {
  const g = new Game('333333', quiz, settings, () => {});
  const a = g.addPlayer('נועה', 'sun');
  if (typeof a === 'string') throw new Error(a);
  const oldToken = a.token;
  assert.equal(g.addPlayer('נועה', 'fish'), 'הכינוי הזה כבר תפוס'); // still connected
  g.setConnected(a.id, false);
  const back = g.addPlayer('נועה', 'fish');
  if (typeof back === 'string') throw new Error(back);
  assert.equal(back.id, a.id);
  assert.notEqual(back.token, oldToken);
  assert.equal(g.getPlayer(a.id, oldToken), undefined);
  assert.equal(g.hostState().players.length, 1);
  g.dispose();
});

test('order questions: shuffled for display, right only in the exact sequence', () => {
  const oq: Quiz = { id: 'o', title: 'O', questions: [{ type: 'order', text: 'סדר', answers: ['א', 'ב', 'ג', 'ד'] }] };
  for (let round = 0; round < 20; round++) {
    const g = new Game('444444', oq, settings, () => {});
    const a = g.addPlayer('a', 'sun'); const b = g.addPlayer('b', 'moon'); const c = g.addPlayer('c', 'owl');
    if (typeof a === 'string' || typeof b === 'string' || typeof c === 'string') throw new Error();
    g.start(); g.next();
    const shown = g.hostState().question!.answers;
    assert.notDeepEqual(shown, ['א', 'ב', 'ג', 'ד']);
    assert.equal(g.playerState(a.id)!.question!.answers!.length, 4); // items always reach phones
    const right = ['א', 'ב', 'ג', 'ד'].map((x) => shown.indexOf(x));
    assert.equal(g.answer(a.id, { order: [0, 0, 1, 2] }), 'צריך לסדר את כל הפריטים');
    assert.equal(g.answer(a.id, { index: 1 }), 'צריך לסדר את כל הפריטים');
    assert.equal(g.answer(a.id, { order: right }), null);
    assert.equal(g.answer(b.id, { order: [...right].reverse() }), null);
    assert.equal(g.answer(c.id, { order: right }), null);
    const hs = g.hostState();
    assert.equal(hs.phase, 'results');
    assert.deepEqual(hs.results!.counts, [2, 1]);
    assert.deepEqual(hs.results!.correctOrder, right);
    assert.ok(g.playerState(a.id)!.lastResult!.correct);
    assert.equal(g.playerState(b.id)!.lastResult!.correctText, 'א ← ב ← ג ← ד');
    g.dispose();
  }
});
