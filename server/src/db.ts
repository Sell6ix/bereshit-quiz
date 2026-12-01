/**
 * Storage for teacher accounts, their quizzes and game reports.
 *
 * - DATABASE_URL set (e.g. a free Neon Postgres) → real Postgres.
 * - not set, outside production → PGlite, Postgres compiled to WASM, in memory (dev & tests).
 * - not set in production → no database: the site works as before with the built-in quizzes only.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

export async function openDb(): Promise<Db | null> {
  const url = process.env.DATABASE_URL;
  let db: Db | null = null;
  if (url) {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: url, max: 5 });
    db = {
      query: (sql, params) => pool.query(sql, params as unknown[]) as never,
      close: () => pool.end(),
    };
  } else if (process.env.NODE_ENV !== 'production' || process.env.MEMORY_DB === '1') {
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite();
    db = {
      query: (sql, params) => lite.query(sql, params as unknown[]) as never,
      close: () => lite.close(),
    };
    console.log('Using an in-memory database (PGlite). Set DATABASE_URL to keep data.');
  }
  if (db) await migrate(db);
  return db;
}

async function migrate(db: Db) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS teachers (
       id uuid PRIMARY KEY,
       google_sub text UNIQUE NOT NULL,
       email text NOT NULL,
       name text NOT NULL,
       created_at timestamptz NOT NULL DEFAULT now()
     )`,
    `CREATE TABLE IF NOT EXISTS quizzes (
       id text PRIMARY KEY,
       owner_id uuid NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
       data jsonb NOT NULL,
       updated_at timestamptz NOT NULL DEFAULT now()
     )`,
    `CREATE INDEX IF NOT EXISTS quizzes_owner ON quizzes(owner_id)`,
    `CREATE TABLE IF NOT EXISTS reports (
       id uuid PRIMARY KEY,
       owner_id uuid NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
       quiz_title text NOT NULL,
       played_at timestamptz NOT NULL DEFAULT now(),
       data jsonb NOT NULL
     )`,
    `CREATE INDEX IF NOT EXISTS reports_owner ON reports(owner_id, played_at DESC)`,
  ];
  for (const sql of statements) await db.query(sql);
}
