import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

/** Google "Sign in with Google" client id (free, from Google Cloud console). Empty = Google sign-in off. */
export const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID ?? '';
/** Dev-only login by name, for local testing without Google. Never on in production. */
export const DEV_LOGIN = process.env.DEV_LOGIN === '1' && process.env.NODE_ENV !== 'production';

const SECRET = (() => {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === 'production' && process.env.DATABASE_URL) {
    console.warn('SESSION_SECRET is not set: teachers will be signed out on every restart.');
  }
  return randomBytes(32).toString('hex');
})();
const SESSION_DAYS = 30;

const google = new OAuth2Client();

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
}

export async function verifyGoogleCredential(credential: string): Promise<GoogleProfile | null> {
  if (!GOOGLE_CLIENT_ID) return null;
  try {
    const ticket = await google.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email || !p.email_verified) return null;
    return { sub: p.sub, email: p.email, name: p.name ?? p.email.split('@')[0] };
  } catch {
    return null;
  }
}

/** Our own session token: teacherId.expiry.signature — no session table needed. */
export function signSession(teacherId: string): string {
  const exp = Date.now() + SESSION_DAYS * 24 * 3600 * 1000;
  const body = `${teacherId}.${exp}`;
  return `${body}.${hmac(body)}`;
}

export function verifySession(token: unknown): string | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [id, exp, sig] = parts;
  const expected = hmac(`${id}.${exp}`);
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  if (!(Number(exp) > Date.now())) return null;
  return id;
}

function hmac(s: string) {
  return createHmac('sha256', SECRET).update(s).digest('base64url');
}
