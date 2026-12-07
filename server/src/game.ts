import { randomUUID } from 'node:crypto';
import {
  AVATAR_LABELS,
  type AvatarKind,
  type GameSettings,
  type HostState,
  type Phase,
  type PlayerState,
  type PublicPlayer,
  type Quiz,
  type QuizQuestion,
  type RankedPlayer,
} from '../../shared/protocol';

export const INTRO_SECONDS = 3;
export const DEFAULT_TIME_LIMIT = 20;
export const MAX_PLAYERS = 300;
/** Extra time the server waits so answers sent at "0" still count over a slow network. */
const GRACE_MS = 300;
const MAX_NICK = 16;

interface Player {
  id: string;
  token: string;
  nickname: string;
  avatar: AvatarKind;
  score: number;
  streak: number;
  bestStreak: number;
  correctCount: number;
  connected: boolean;
  lastResult?: PlayerState['lastResult'];
  lastDelta: number;
}

interface Answer {
  index?: number;
  order?: number[];
  ms: number;
}

/** A question as played: answers possibly shuffled, the right answer re-pointed. */
interface GameQuestion extends QuizQuestion {
  type: 'choice' | 'order';
  /** choice: index of the right answer in the shown order (-1 for order questions) */
  correct: number;
  /** order: shown-answer indexes in the right sequence */
  correctOrder: number[];
}

/** Who needs a fresh state after a change: everybody, or the host plus one player. */
export type NotifyTarget = { all: true } | { playerId: string };

/**
 * One live game. Pure game logic: it knows nothing about sockets.
 * Every change calls `notify`, and the server pushes new states to clients.
 */
export class Game {
  readonly hostToken = randomUUID();
  readonly createdAt = Date.now();
  lastActivity = Date.now();

  phase: Phase = 'lobby';
  private readonly questions: GameQuestion[];
  private readonly players = new Map<string, Player>();
  private qi = -1;
  private stage = 0;
  private timer: NodeJS.Timeout | null = null;
  private phaseEndsAt: number | null = null;
  private questionStartedAt = 0;
  private answers = new Map<string, Answer>();
  private counts: number[] = [];
  private readonly stats: { text: string; correct: number; total: number }[] = [];

  constructor(
    readonly pin: string,
    private readonly quiz: Quiz,
    readonly settings: GameSettings,
    private readonly notify: (target: NotifyTarget) => void,
    /** called once when the game reaches the podium */
    private onFinish?: (final: HostState) => void,
  ) {
    this.questions = quiz.questions.map((q) => prepareQuestion(q, settings.shuffleAnswers));
  }

  /* ------------------------------ players ------------------------------ */

  addPlayer(rawNick: string, avatar: AvatarKind): Player | string {
    if (this.phase === 'podium') return 'המשחק כבר הסתיים';
    if (this.players.size >= MAX_PLAYERS) return 'המשחק מלא';

    let nickname: string;
    if (this.settings.friendlyNicknames) {
      nickname = this.uniqueNick(friendlyNick(avatar));
    } else {
      nickname = cleanNick(rawNick);
      if (!nickname) return 'צריך לבחור כינוי';
      const existing = this.findByNick(nickname);
      if (existing?.connected) return 'הכינוי הזה כבר תפוס';
      if (existing) {
        // Same nickname as a player who dropped out (new phone, cleared browser):
        // let them back in with their score. The old token stops working.
        existing.token = randomUUID();
        existing.avatar = avatar;
        existing.connected = true;
        this.touch();
        this.notify({ all: true });
        return existing;
      }
    }

    const player: Player = {
      id: randomUUID(), token: randomUUID(), nickname, avatar,
      score: 0, streak: 0, bestStreak: 0, correctCount: 0, connected: true, lastDelta: 0,
    };
    this.players.set(player.id, player);
    this.touch();
    this.notify({ all: true });
    return player;
  }

  getPlayer(id: string, token: string): Player | undefined {
    const p = this.players.get(id);
    return p && p.token === token ? p : undefined;
  }

  setConnected(playerId: string, connected: boolean) {
    const p = this.players.get(playerId);
    if (!p || p.connected === connected) return;
    p.connected = connected;
    this.notify({ playerId });
    // a player leaving mid-question may be the last one we were waiting for
    if (!connected && this.phase === 'question') this.maybeEndQuestion();
  }

  setAvatar(playerId: string, avatar: AvatarKind) {
    const p = this.players.get(playerId);
    if (!p || this.phase !== 'lobby') return;
    p.avatar = avatar;
    this.touch();
    this.notify({ all: true });
  }

  kick(playerId: string): boolean {
    const removed = this.players.delete(playerId);
    this.answers.delete(playerId);
    if (removed) {
      this.touch();
      this.notify({ all: true });
      if (this.phase === 'question') this.maybeEndQuestion();
    }
    return removed;
  }

  /* ------------------------------ flow ------------------------------ */

  start(): string | null {
    if (this.phase !== 'lobby') return 'המשחק כבר התחיל';
    if (this.players.size === 0) return 'אין עדיין שחקנים';
    this.toIntro(0);
    return null;
  }

  /** Is the game still on the screen the host pressed a button on? (Missing fields match anything.) */
  isAt(step: { from?: Phase; q?: number }): boolean {
    if (step.from !== undefined && step.from !== this.phase) return false;
    if (step.q !== undefined && this.phase !== 'lobby' && step.q !== this.qi) return false;
    return true;
  }

  /** The host's "next" button. */
  next(): string | null {
    this.touch();
    const q = this.questions[this.qi];
    const isLast = this.qi === this.questions.length - 1;
    switch (this.phase) {
      case 'lobby':
        return this.start();
      case 'intro':
        this.toQuestion();
        return null;
      case 'question':
        this.endQuestion();
        return null;
      case 'results':
        if (!isLast) this.setPhase('leaderboard');
        else if (q.reveal) this.toReveal();
        else this.setPhase('podium');
        return null;
      case 'leaderboard':
        if (q.reveal) this.toReveal();
        else this.toIntro(this.qi + 1);
        return null;
      case 'reveal':
        if (isLast) this.setPhase('podium');
        else this.toIntro(this.qi + 1);
        return null;
      case 'podium':
        return 'המשחק הסתיים';
    }
  }

  answer(playerId: string, payload: { index?: unknown; order?: unknown }): string | null {
    if (this.phase !== 'question') return 'הזמן לענות עבר';
    const p = this.players.get(playerId);
    if (!p) return 'שחקן לא נמצא';
    if (this.answers.has(playerId)) return 'כבר ענית';
    const q = this.questions[this.qi];
    const n = q.answers.length;
    const ms = Date.now() - this.questionStartedAt;

    if (q.type === 'order') {
      const order = payload.order;
      const valid =
        Array.isArray(order) &&
        order.length === n &&
        order.every((i) => Number.isInteger(i) && i >= 0 && i < n) &&
        new Set(order).size === n;
      if (!valid) return 'צריך לסדר את כל הפריטים';
      this.answers.set(playerId, { order: order as number[], ms });
    } else {
      const index = payload.index;
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= n) return 'תשובה לא תקינה';
      this.answers.set(playerId, { index, ms });
    }
    this.touch();
    this.notify({ playerId });
    this.maybeEndQuestion();
    return null;
  }

  dispose() {
    this.clearTimer();
  }

  private toIntro(index: number) {
    this.qi = index;
    this.answers = new Map();
    this.setPhase('intro', INTRO_SECONDS * 1000, () => this.toQuestion());
  }

  private toQuestion() {
    const limit = this.timeLimit();
    this.questionStartedAt = Date.now();
    this.answers = new Map();
    this.setPhase('question', limit === null ? null : limit * 1000 + GRACE_MS, () => this.endQuestion());
  }

  private maybeEndQuestion() {
    const waiting = [...this.players.values()].some((p) => p.connected && !this.answers.has(p.id));
    if (!waiting && this.answers.size > 0) this.endQuestion();
  }

  private endQuestion() {
    if (this.phase !== 'question') return;
    const q = this.questions[this.qi];
    const limit = this.timeLimit();
    const multiplier = q.points ?? 1;

    const isRight = (a: Answer | undefined) =>
      a !== undefined &&
      (q.type === 'order' ? sameOrder(a.order, q.correctOrder) : a.index === q.correct);

    if (q.type === 'order') {
      const right = [...this.answers.values()].filter(isRight).length;
      this.counts = [right, this.answers.size - right];
    } else {
      this.counts = q.answers.map(() => 0);
      for (const a of this.answers.values()) this.counts[a.index!]++;
    }
    const correctText =
      q.type === 'order' ? q.correctOrder.map((i) => q.answers[i]).join(' ← ') : q.answers[q.correct];

    let correctTotal = 0;
    for (const p of this.players.values()) {
      const a = this.answers.get(p.id);
      const correct = a !== undefined && isRight(a);
      let points = 0;
      if (correct) {
        correctTotal++;
        p.correctCount++;
        p.streak++;
        p.bestStreak = Math.max(p.bestStreak, p.streak);
        points = scoreFor(a!.ms, limit, multiplier, p.streak);
      } else {
        p.streak = 0;
      }
      p.score += points;
      p.lastDelta = points;
      p.lastResult = { correct, points, correctText, streak: p.streak };
    }
    this.stats[this.qi] = { text: q.text, correct: correctTotal, total: this.players.size };
    this.setPhase('results');
  }

  private toReveal() {
    const q = this.questions[this.qi];
    if (q.reveal) this.stage = Math.max(this.stage, q.reveal.stage);
    this.setPhase('reveal');
  }

  private setPhase(phase: Phase, durationMs: number | null = null, onEnd?: () => void) {
    this.clearTimer();
    this.phase = phase;
    this.phaseEndsAt = durationMs === null ? null : Date.now() + durationMs;
    if (durationMs !== null && onEnd) this.timer = setTimeout(onEnd, durationMs);
    if (phase === 'podium') this.stage = Math.max(this.stage, this.maxRevealStage());
    this.notify({ all: true });
    if (phase === 'podium' && this.onFinish) {
      const cb = this.onFinish;
      this.onFinish = undefined;
      cb(this.hostState());
    }
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private timeLimit(): number | null {
    if (this.settings.unlimitedTime) return null;
    return this.questions[this.qi]?.timeLimit ?? DEFAULT_TIME_LIMIT;
  }

  private remainingMs(): number | null {
    if (this.phaseEndsAt === null) return null;
    const grace = this.phase === 'question' ? GRACE_MS : 0;
    return Math.max(0, this.phaseEndsAt - Date.now() - grace);
  }

  private maxRevealStage() {
    return this.questions.reduce((m, q) => Math.max(m, q.reveal?.stage ?? 0), 0);
  }

  private touch() {
    this.lastActivity = Date.now();
  }

  /* ------------------------------ views ------------------------------ */

  private ranked(): (Player & { rank: number })[] {
    return [...this.players.values()]
      .sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname, 'he'))
      .map((p, i) => ({ ...p, rank: i + 1 }));
  }

  hostState(): HostState {
    const q = this.questions[this.qi];
    const ranked = this.ranked();
    const toRanked = (p: Player & { rank: number }): RankedPlayer => ({
      nickname: p.nickname, avatar: p.avatar, score: p.score, rank: p.rank,
    });
    const s: HostState = {
      pin: this.pin,
      phase: this.phase,
      quizTitle: this.quiz.title,
      settings: this.settings,
      players: [...this.players.values()].map(
        (p): PublicPlayer => ({ id: p.id, nickname: p.nickname, avatar: p.avatar, score: p.score, connected: p.connected }),
      ),
      questionCount: this.questions.length,
      stage: this.stage,
    };
    if (q && this.phase !== 'lobby') {
      s.question = {
        index: this.qi, type: q.type, text: q.text, answers: q.answers, tag: q.tag,
        points: q.points ?? 1, timeLimit: this.timeLimit(),
        remainingMs: this.phase === 'question' ? this.remainingMs() : null,
      };
    }
    if (this.phase === 'intro') s.countdown = Math.ceil((this.remainingMs() ?? 0) / 1000);
    if (this.phase === 'question') s.answeredCount = this.answers.size;
    if (this.phase === 'results') {
      s.results = { counts: this.counts, correct: q.correct };
      if (q.type === 'order') s.results.correctOrder = q.correctOrder;
    }
    if (this.phase === 'leaderboard') {
      s.leaderboard = ranked.slice(0, 5).map((p) => ({ ...toRanked(p), delta: p.lastDelta }));
    }
    if (this.phase === 'reveal' && q.reveal) s.reveal = { ...q.reveal, tag: q.tag };
    if (this.phase === 'podium') {
      s.podium = ranked.slice(0, 3).map(toRanked);
      s.report = ranked.map((p) => ({
        nickname: p.nickname, score: p.score, correctCount: p.correctCount, bestStreak: p.bestStreak,
      }));
      s.questionStats = this.stats.map((x) => ({
        text: x.text, correctPct: x.total ? Math.round((x.correct / x.total) * 100) : 0,
      }));
    }
    return s;
  }

  playerState(playerId: string): PlayerState | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    const ranked = this.ranked();
    const rank = ranked.find((r) => r.id === p.id)?.rank ?? ranked.length;
    const q = this.questions[this.qi];
    const s: PlayerState = {
      pin: this.pin,
      phase: this.phase,
      me: { id: p.id, nickname: p.nickname, avatar: p.avatar, score: p.score, rank, streak: p.streak },
      questionCount: this.questions.length,
      questionIndex: Math.max(this.qi, 0),
    };
    if (q && (this.phase === 'intro' || this.phase === 'question')) {
      const show = this.settings.showQuestionOnDevices;
      s.question = {
        type: q.type,
        answerCount: q.answers.length,
        text: show || q.type === 'order' ? q.text : undefined,
        // an order question can't be played with shapes alone, so its items always go to the phones
        answers: (show || q.type === 'order') && this.phase === 'question' ? q.answers : undefined,
        tag: q.tag,
        points: q.points ?? 1,
        remainingMs: this.phase === 'question' ? this.remainingMs() : null,
      };
    }
    if (this.phase === 'intro') s.countdown = Math.ceil((this.remainingMs() ?? 0) / 1000);
    if (this.phase === 'question') {
      const a = this.answers.get(p.id);
      s.myAnswer = a?.index ?? null;
      s.myOrder = a?.order ?? null;
      s.answeredInMs = a?.ms ?? null;
    }
    if (this.phase === 'results' || this.phase === 'leaderboard' || this.phase === 'reveal') {
      s.lastResult = p.lastResult;
    }
    if (this.phase === 'podium') {
      s.final = {
        rank, score: p.score, correctCount: p.correctCount, bestStreak: p.bestStreak, playerCount: ranked.length,
      };
    }
    return s;
  }

  playerIds(): string[] {
    return [...this.players.keys()];
  }

  private findByNick(nick: string): Player | undefined {
    const n = nick.toLocaleLowerCase();
    return [...this.players.values()].find((p) => p.nickname.toLocaleLowerCase() === n);
  }

  private nickTaken(nick: string) {
    return this.findByNick(nick) !== undefined;
  }

  private uniqueNick(base: string) {
    if (!this.nickTaken(base)) return base;
    for (let i = 2; ; i++) if (!this.nickTaken(`${base} ${i}`)) return `${base} ${i}`;
  }
}

/* ------------------------------ helpers ------------------------------ */

/**
 * Kahoot-style speed scoring: an instant answer earns the full base,
 * an answer at the last moment earns half. A streak adds up to +500.
 */
export function scoreFor(ms: number, limitSec: number | null, multiplier: number, streak: number): number {
  if (multiplier === 0) return 0;
  const base = 1000 * multiplier;
  const factor = limitSec === null ? 1 : Math.min(1, Math.max(0.5, 1 - ms / (limitSec * 1000) / 2));
  const streakBonus = Math.min(Math.max(streak - 1, 0), 5) * 100;
  return Math.round(base * factor) + streakBonus;
}

export function cleanNick(raw: string): string {
  return String(raw ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NICK);
}

const FEMININE: AvatarKind[] = ['sun', 'bird', 'sheep', 'dove', 'bee', 'frog'];
const ADJECTIVES: [string, string][] = [
  ['זריז', 'זריזה'], ['חכם', 'חכמה'], ['אמיץ', 'אמיצה'], ['שמח', 'שמחה'],
  ['נוצץ', 'נוצצת'], ['סקרן', 'סקרנית'], ['מהיר', 'מהירה'], ['שקט', 'שקטה'],
];

function friendlyNick(avatar: AvatarKind): string {
  const [m, f] = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  return `${AVATAR_LABELS[avatar]} ${FEMININE.includes(avatar) ? f : m}`;
}

function shuffled(n: number): number[] {
  const order = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/**
 * Fixes the order answers are shown in for this game.
 * Order questions are always shuffled (and never left in the right order), or they'd be free points.
 */
export function prepareQuestion(q: QuizQuestion, shuffleAnswers: boolean): GameQuestion {
  const n = q.answers.length;
  if (q.type === 'order') {
    let perm = shuffled(n);
    for (let tries = 0; tries < 10 && perm.every((v, i) => v === i); tries++) perm = shuffled(n);
    // perm[k] = original position of the k-th shown item; the right sequence is original 0,1,2,…
    return {
      ...q, type: 'order', answers: perm.map((i) => q.answers[i]), correct: -1,
      correctOrder: [...Array(n).keys()].map((orig) => perm.indexOf(orig)),
    };
  }
  const perm = shuffleAnswers ? shuffled(n) : [...Array(n).keys()];
  return {
    ...q, type: 'choice', answers: perm.map((i) => q.answers[i]), correct: perm.indexOf(q.correct ?? 0), correctOrder: [],
  };
}

function sameOrder(a: number[] | undefined, b: number[]): boolean {
  return !!a && a.length === b.length && a.every((v, i) => v === b[i]);
}
