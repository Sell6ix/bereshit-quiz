import { randomUUID } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Quiz } from '../../shared/protocol';
import { DEV_LOGIN, GOOGLE_CLIENT_ID, signSession, verifyGoogleCredential, verifySession } from './auth';
import type { Db } from './db';
import { questionSchema } from './quizzes';

const MAX_QUIZZES_PER_TEACHER = 100;

/** Quizzes come from JSON files (built-in) and from the database (teachers' own, id "u-<uuid>"). */
export class QuizStore {
  constructor(private readonly files: Map<string, Quiz>, private readonly db: Db | null) {}

  builtIn(): Quiz[] {
    return [...this.files.values()];
  }

  async get(id: string): Promise<{ quiz: Quiz; ownerId: string | null } | null> {
    const file = this.files.get(id);
    if (file) return { quiz: file, ownerId: null };
    if (!this.db || !id.startsWith('u-')) return null;
    const { rows } = await this.db.query<{ data: Quiz; owner_id: string }>(
      'SELECT data, owner_id FROM quizzes WHERE id = $1', [id],
    );
    return rows[0] ? { quiz: { ...rows[0].data, id }, ownerId: rows[0].owner_id } : null;
  }

  async ownedBy(teacherId: string): Promise<Quiz[]> {
    if (!this.db) return [];
    const { rows } = await this.db.query<{ id: string; data: Quiz }>(
      'SELECT id, data FROM quizzes WHERE owner_id = $1 ORDER BY updated_at DESC', [teacherId],
    );
    return rows.map((r) => ({ ...r.data, id: r.id }));
  }
}

const quizBody = z.object({
  title: z.string().trim().min(1).max(80),
  subtitle: z.string().trim().max(120).optional(),
  questions: z.array(questionSchema).min(1).max(100),
});

export interface ReportData {
  quizId: string;
  players: { nickname: string; score: number; correctCount: number; bestStreak: number }[];
  questions: { text: string; correctPct: number }[];
}

export async function saveReport(db: Db, ownerId: string, quizTitle: string, data: ReportData) {
  await db.query('INSERT INTO reports (id, owner_id, quiz_title, data) VALUES ($1, $2, $3, $4)', [
    randomUUID(), ownerId, quizTitle, JSON.stringify(data),
  ]);
}

type AuthedRequest = Request & { teacherId?: string };

export function apiRouter(db: Db | null, store: QuizStore) {
  const r = express.Router();
  r.use(express.json({ limit: '200kb' }));

  r.get('/config', (_req, res) => {
    res.json({ accounts: !!db && (!!GOOGLE_CLIENT_ID || DEV_LOGIN), googleClientId: GOOGLE_CLIENT_ID || null, devLogin: !!db && DEV_LOGIN });
  });

  /** Public: a quiz with its answers, for solo practice (/solo/:id). Teachers' quiz ids are unguessable. */
  r.get('/quizzes/:id/play', async (req, res) => {
    const found = await store.get(String(req.params.id));
    if (!found) return res.status(404).json({ error: 'החידון לא נמצא' });
    res.json(found.quiz);
  });

  if (!db) {
    r.use((_req, res) => res.status(503).json({ error: 'אין מסד נתונים בשרת הזה' }));
    return r;
  }

  const upsertTeacher = async (sub: string, email: string, name: string) => {
    const { rows } = await db.query<{ id: string; name: string; email: string }>(
      `INSERT INTO teachers (id, google_sub, email, name) VALUES ($1, $2, $3, $4)
       ON CONFLICT (google_sub) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name
       RETURNING id, name, email`,
      [randomUUID(), sub, email, name],
    );
    return rows[0];
  };

  r.post('/auth/google', async (req, res) => {
    const profile = await verifyGoogleCredential(String(req.body?.credential ?? ''));
    if (!profile) return res.status(401).json({ error: 'ההתחברות עם Google נכשלה' });
    const t = await upsertTeacher(profile.sub, profile.email, profile.name);
    res.json({ token: signSession(t.id), teacher: t });
  });

  if (DEV_LOGIN) {
    r.post('/auth/dev', async (req, res) => {
      const name = String(req.body?.name ?? '').trim().slice(0, 40) || 'מורה';
      const t = await upsertTeacher(`dev:${name}`, `${encodeURIComponent(name)}@dev.local`, name);
      res.json({ token: signSession(t.id), teacher: t });
    });
  }

  const auth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? '';
    const id = verifySession(header.startsWith('Bearer ') ? header.slice(7) : '');
    if (!id) return res.status(401).json({ error: 'צריך להתחבר' });
    req.teacherId = id;
    next();
  };

  r.get('/me', auth, async (req: AuthedRequest, res) => {
    const { rows } = await db.query('SELECT id, name, email FROM teachers WHERE id = $1', [req.teacherId]);
    if (!rows[0]) return res.status(401).json({ error: 'צריך להתחבר' });
    res.json(rows[0]);
  });

  r.get('/my/quizzes', auth, async (req: AuthedRequest, res) => {
    const quizzes = await store.ownedBy(req.teacherId!);
    res.json(quizzes.map((q) => ({ id: q.id, title: q.title, subtitle: q.subtitle, questionCount: q.questions.length })));
  });

  r.get('/my/quizzes/:id', auth, async (req: AuthedRequest, res) => {
    const found = await store.get(String(req.params.id));
    if (!found || found.ownerId !== req.teacherId) return res.status(404).json({ error: 'החידון לא נמצא' });
    res.json(found.quiz);
  });

  const parseQuiz = (body: unknown, res: Response) => {
    const parsed = quizBody.safeParse(body);
    if (parsed.success) return parsed.data;
    const issue = parsed.error.issues[0];
    const where = issue.path[0] === 'questions' && typeof issue.path[1] === 'number' ? `שאלה ${issue.path[1] + 1}: ` : '';
    res.status(400).json({ error: `${where}${issue.message}` });
    return null;
  };

  r.post('/my/quizzes', auth, async (req: AuthedRequest, res) => {
    const data = parseQuiz(req.body, res);
    if (!data) return;
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM quizzes WHERE owner_id = $1', [req.teacherId]);
    if (rows[0].n >= MAX_QUIZZES_PER_TEACHER) return res.status(400).json({ error: 'הגעת למספר החידונים המרבי' });
    const id = `u-${randomUUID()}`;
    await db.query('INSERT INTO quizzes (id, owner_id, data) VALUES ($1, $2, $3)', [id, req.teacherId, JSON.stringify({ ...data, id })]);
    res.status(201).json({ id });
  });

  r.put('/my/quizzes/:id', auth, async (req: AuthedRequest, res) => {
    const data = parseQuiz(req.body, res);
    if (!data) return;
    const id = String(req.params.id);
    const { rows } = await db.query(
      'UPDATE quizzes SET data = $1, updated_at = now() WHERE id = $2 AND owner_id = $3 RETURNING id',
      [JSON.stringify({ ...data, id }), id, req.teacherId],
    );
    if (!rows[0]) return res.status(404).json({ error: 'החידון לא נמצא' });
    res.json({ id });
  });

  r.delete('/my/quizzes/:id', auth, async (req: AuthedRequest, res) => {
    await db.query('DELETE FROM quizzes WHERE id = $1 AND owner_id = $2', [String(req.params.id), req.teacherId]);
    res.status(204).end();
  });

  r.get('/my/reports', auth, async (req: AuthedRequest, res) => {
    const { rows } = await db.query(
      `SELECT id, quiz_title AS "quizTitle", played_at AS "playedAt", data
       FROM reports WHERE owner_id = $1 ORDER BY played_at DESC LIMIT 100`,
      [req.teacherId],
    );
    res.json(rows);
  });

  r.delete('/my/reports/:id', auth, async (req: AuthedRequest, res) => {
    await db.query('DELETE FROM reports WHERE id = $1 AND owner_id = $2', [String(req.params.id), req.teacherId]);
    res.status(204).end();
  });

  // express 5 passes async errors here
  r.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ error: 'שגיאת שרת' });
  });
  return r;
}
