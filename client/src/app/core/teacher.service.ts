import { Injectable, signal } from '@angular/core';
import type { Quiz } from '@shared/protocol';

export interface Teacher { id: string; name: string; email: string }
export interface ServerConfig { accounts: boolean; googleClientId: string | null; devLogin: boolean }
export interface MyQuiz { id: string; title: string; subtitle?: string; questionCount: number }
export interface Report {
  id: string;
  quizTitle: string;
  playedAt: string;
  data: {
    quizId: string;
    players: { nickname: string; score: number; correctCount: number; bestStreak: number }[];
    questions: { text: string; correctPct: number }[];
  };
}
export type QuizDraft = Omit<Quiz, 'id'>;

const TOKEN_KEY = 'bereshit-teacher';

export function teacherToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Teacher sign-in (Google, or a dev login locally) and the small REST API for quizzes and reports. */
@Injectable({ providedIn: 'root' })
export class TeacherService {
  readonly config = signal<ServerConfig | null>(null);
  readonly me = signal<Teacher | null>(null);
  readonly ready = signal(false);
  /** called after sign-in / sign-out so the socket reconnects with the right identity */
  onAuthChange: () => void = () => undefined;

  constructor() {
    void this.init();
  }

  private async init() {
    try {
      this.config.set(await (await fetch('/api/config')).json());
      if (teacherToken()) {
        const me = await this.api<Teacher>('GET', '/api/me');
        this.me.set(me);
      }
    } catch {
      this.setToken(null);
    } finally {
      this.ready.set(true);
    }
  }

  async loginWithGoogle(credential: string) {
    const res = await this.api<{ token: string; teacher: Teacher }>('POST', '/api/auth/google', { credential });
    this.signedIn(res.token, res.teacher);
  }

  async devLogin(name: string) {
    const res = await this.api<{ token: string; teacher: Teacher }>('POST', '/api/auth/dev', { name });
    this.signedIn(res.token, res.teacher);
  }

  logout() {
    this.setToken(null);
    this.me.set(null);
    this.onAuthChange();
  }

  listQuizzes() { return this.api<MyQuiz[]>('GET', '/api/my/quizzes'); }
  getQuiz(id: string) { return this.api<Quiz>('GET', `/api/my/quizzes/${encodeURIComponent(id)}`); }
  createQuiz(q: QuizDraft) { return this.api<{ id: string }>('POST', '/api/my/quizzes', q); }
  updateQuiz(id: string, q: QuizDraft) { return this.api<{ id: string }>('PUT', `/api/my/quizzes/${encodeURIComponent(id)}`, q); }
  deleteQuiz(id: string) { return this.api<void>('DELETE', `/api/my/quizzes/${encodeURIComponent(id)}`); }
  listReports() { return this.api<Report[]>('GET', '/api/my/reports'); }
  deleteReport(id: string) { return this.api<void>('DELETE', `/api/my/reports/${encodeURIComponent(id)}`); }

  /** Throws an Error whose message is the server's (Hebrew) error text. */
  async api<T>(method: string, url: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    const token = teacherToken();
    if (token) headers['authorization'] = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new Error('אין חיבור לשרת');
    }
    if (res.status === 401 && token) {
      this.setToken(null);
      this.me.set(null);
    }
    if (res.status === 204) return undefined as T;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? 'שגיאה');
    return data as T;
  }

  private signedIn(token: string, teacher: Teacher) {
    this.setToken(token);
    this.me.set(teacher);
    this.onAuthChange();
  }

  private setToken(token: string | null) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  }
}
