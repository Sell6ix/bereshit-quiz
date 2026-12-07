/**
 * Shared types and constants between server and client.
 * Both sides import this file (server via relative path, client via the @shared alias).
 */

export const AVATARS = [
  'sun', 'moon', 'star', 'fish', 'bird', 'whale',
  'tree', 'flower', 'lion', 'sheep', 'owl', 'turtle',
  'dove', 'deer', 'bee', 'butterfly', 'frog', 'camel', 'rabbit', 'elephant',
] as const;
export type AvatarKind = (typeof AVATARS)[number];

export const AVATAR_LABELS: Record<AvatarKind, string> = {
  sun: 'שמש', moon: 'ירח', star: 'כוכב', fish: 'דג', bird: 'ציפור', whale: 'לווייתן',
  tree: 'עץ', flower: 'פרח', lion: 'אריה', sheep: 'כבשה', owl: 'ינשוף', turtle: 'צב',
  dove: 'יונה', deer: 'צבי', bee: 'דבורה', butterfly: 'פרפר', frog: 'צפרדע', camel: 'גמל', rabbit: 'ארנב', elephant: 'פיל',
};

/** Background stage: 0 = darkness … 7 = Shabbat, 8 = Gan Eden (chapter 2). */
export const MAX_STAGE = 8;

export type Phase =
  | 'lobby'       // players joining
  | 'intro'       // "get ready" countdown before a question
  | 'question'    // answering
  | 'results'     // answer distribution
  | 'leaderboard' // top 5
  | 'reveal'      // full-screen "creation" moment, background grows
  | 'podium';     // game over

export interface GameSettings {
  shuffleAnswers: boolean;
  showQuestionOnDevices: boolean;
  friendlyNicknames: boolean;
  unlimitedTime: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  shuffleAnswers: true,
  showQuestionOnDevices: true,
  friendlyNicknames: false,
  unlimitedTime: false,
};

/* ---------- quiz file format (server/quizzes/*.json) ---------- */

export interface QuizReveal {
  /** Background stage shown after this question (1–8). */
  stage: number;
  /** Short verse shown big on the reveal screen. */
  verse: string;
  /** What was added, e.g. "אור". */
  label: string;
}

export type QuestionType = 'choice' | 'order';

export interface QuizQuestion {
  /** 'choice' (default): pick one answer. 'order': put the answers in the right order. */
  type?: QuestionType;
  text: string;
  /** 2–4 answers. For 'order' questions: the items IN THE CORRECT ORDER (players see them shuffled). */
  answers: string[];
  /** 'choice' only: index of the correct answer in `answers`. */
  correct?: number;
  /** Seconds; default 20. */
  timeLimit?: number;
  /** 0 = no points, 1 = normal, 2 = double. Default 1. */
  points?: 0 | 1 | 2;
  /** Small label above the question, e.g. "יום ראשון". */
  tag?: string;
  reveal?: QuizReveal;
}

export interface Quiz {
  id: string;
  title: string;
  subtitle?: string;
  questions: QuizQuestion[];
}

export interface QuizSummary {
  id: string;
  title: string;
  subtitle?: string;
  questionCount: number;
  /** created by the signed-in teacher */
  own?: boolean;
}

/* ---------- state pushed to clients ---------- */

export interface PublicPlayer {
  id: string;
  nickname: string;
  avatar: AvatarKind;
  score: number;
  connected: boolean;
}

export interface RankedPlayer {
  nickname: string;
  avatar: AvatarKind;
  score: number;
  rank: number;
}

export interface HostQuestion {
  index: number;
  type: QuestionType;
  text: string;
  answers: string[];
  tag?: string;
  points: 0 | 1 | 2;
  /** null = unlimited. */
  timeLimit: number | null;
  /** Milliseconds left when this state was sent (null = unlimited). */
  remainingMs: number | null;
}

export interface HostState {
  pin: string;
  phase: Phase;
  quizTitle: string;
  settings: GameSettings;
  players: PublicPlayer[];
  questionCount: number;
  /** Background stage currently built (0–7). */
  stage: number;
  question?: HostQuestion;
  /** intro countdown seconds left */
  countdown?: number;
  answeredCount?: number;
  /**
   * choice: counts per answer, `correct` = right answer.
   * order: counts = [right, wrong], correct = -1, correctOrder = answer indexes in the right order.
   */
  results?: { counts: number[]; correct: number; correctOrder?: number[] };
  leaderboard?: (RankedPlayer & { delta: number })[];
  reveal?: QuizReveal & { tag?: string };
  podium?: RankedPlayer[];
  /** Full table for the CSV export, present on podium. */
  report?: {
    nickname: string; score: number; correctCount: number; bestStreak: number;
  }[];
  questionStats?: { text: string; correctPct: number }[];
}

export interface PlayerState {
  pin: string;
  phase: Phase;
  me: { id: string; nickname: string; avatar: AvatarKind; score: number; rank: number; streak: number };
  questionCount: number;
  questionIndex: number;
  question?: {
    type: QuestionType;
    answerCount: number;
    text?: string;
    answers?: string[];
    tag?: string;
    points: 0 | 1 | 2;
    remainingMs: number | null;
  };
  countdown?: number;
  myAnswer?: number | null;
  /** order questions: what this player sent */
  myOrder?: number[] | null;
  answeredInMs?: number | null;
  lastResult?: { correct: boolean; points: number; correctText: string; streak: number };
  final?: { rank: number; score: number; correctCount: number; bestStreak: number; playerCount: number };
}

/* ---------- socket events ---------- */

export type Ack<T = object> = (res: ({ ok: true } & T) | { ok: false; error: string }) => void;

export interface HostStep {
  from?: Phase;
  /** question index the host was on */
  q?: number;
}

export interface ClientToServer {
  'quiz:list': (cb: Ack<{ quizzes: QuizSummary[] }>) => void;
  'host:create': (p: { quizId: string; settings: GameSettings }, cb: Ack<{ pin: string; hostToken: string }>) => void;
  'host:resume': (p: { pin: string; hostToken: string }, cb: Ack) => void;
  'host:start': (cb?: Ack) => void;
  /**
   * `from` = the screen the host was looking at when the button was pressed. The server ignores a press made
   * from a screen that is already gone, so a double click or a slow network never skips a screen.
   */
  'host:next': (p: HostStep | Ack | undefined, cb?: Ack) => void;
  'host:skip': (p: HostStep | Ack | undefined, cb?: Ack) => void;
  'host:kick': (p: { playerId: string }, cb?: Ack) => void;
  'host:end': (cb?: Ack) => void;
  'player:join': (p: { pin: string; nickname: string; avatar: AvatarKind }, cb: Ack<{ playerId: string; token: string }>) => void;
  'player:resume': (p: { pin: string; playerId: string; token: string }, cb: Ack) => void;
  'player:avatar': (p: { avatar: AvatarKind }, cb?: Ack) => void;
  /** `index` for choice questions, `order` (answer indexes, first to last) for order questions. */
  'player:answer': (p: { index?: number; order?: number[] }, cb?: Ack) => void;
}

export interface ServerToClient {
  'host:state': (s: HostState) => void;
  'player:state': (s: PlayerState) => void;
  'player:kicked': () => void;
  'game:ended': () => void;
}
