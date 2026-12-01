/** Remembers who this browser is in a game, so a refresh or a dropped connection can resume. */
export type Session =
  | { kind: 'host'; pin: string; hostToken: string }
  | { kind: 'player'; pin: string; playerId: string; token: string };

const KEY = 'bereshit-session';

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: resume just won't work */
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
