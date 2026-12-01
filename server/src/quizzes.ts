import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { MAX_STAGE, type Quiz, type QuizSummary } from '../../shared/protocol';

export const questionSchema = z
  .object({
    type: z.enum(['choice', 'order']).optional(),
    text: z.string().min(1).max(200),
    answers: z.array(z.string().min(1).max(80)).min(2).max(4),
    correct: z.number().int().min(0).optional(),
    timeLimit: z.number().int().min(5).max(240).optional(),
    points: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    tag: z.string().max(40).optional(),
    reveal: z
      .object({
        stage: z.number().int().min(1).max(MAX_STAGE),
        verse: z.string().min(1).max(120),
        label: z.string().min(1).max(60),
      })
      .optional(),
  })
  .refine((q) => (q.type === 'order' ? q.correct === undefined : q.correct !== undefined && q.correct < q.answers.length), {
    message: 'choice questions need `correct` pointing to an existing answer; order questions must not have `correct`',
  });

export const quizSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  title: z.string().min(1).max(80),
  subtitle: z.string().max(120).optional(),
  questions: z.array(questionSchema).min(1).max(100),
});

/** Loads every *.json file in the quizzes folder once at startup and validates it. */
export function loadQuizzes(dir: string): Map<string, Quiz> {
  const quizzes = new Map<string, Quiz>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    const parsed = quizSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Invalid quiz file ${file}: ${parsed.error.message}`);
    }
    if (quizzes.has(parsed.data.id)) throw new Error(`Duplicate quiz id ${parsed.data.id}`);
    quizzes.set(parsed.data.id, parsed.data as Quiz);
  }
  return quizzes;
}

export function summarize(q: Quiz): QuizSummary {
  return { id: q.id, title: q.title, subtitle: q.subtitle, questionCount: q.questions.length };
}
