import { Injectable, signal } from '@angular/core';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServer, HostState, PlayerState, ServerToClient } from '@shared/protocol';
import { clearSession, loadSession, saveSession, type Session } from './session';
import { teacherToken } from './teacher.service';

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

@Injectable({ providedIn: 'root' })
export class SocketService {
  // the auth callback runs on every (re)connect, so a teacher who just signed in is recognised
  private readonly socket: Socket<ServerToClient, ClientToServer> = io({
    // Start with plain HTTP long-polling and upgrade to WebSocket when the network allows it.
    // Some school / company networks block WebSockets: websocket-first would hang on "connecting…" there.
    transports: ['polling', 'websocket'],
    tryAllTransports: true,
    auth: (cb) => cb({ token: teacherToken() }),
  });

  readonly connected = signal(false);
  readonly hostState = signal<HostState | null>(null);
  readonly playerState = signal<PlayerState | null>(null);
  /** Set when the game is gone (ended by host, expired) or this player was removed. */
  readonly gone = signal<'ended' | 'kicked' | null>(null);
  /** performance.now() when the last state arrived — timers count down from here. */
  readonly receivedAt = signal(0);

  constructor() {
    this.socket.on('connect', () => {
      this.connected.set(true);
      void this.resume();
    });
    this.socket.on('disconnect', () => this.connected.set(false));
    this.socket.on('host:state', (s) => {
      this.receivedAt.set(performance.now());
      this.hostState.set(s);
    });
    this.socket.on('player:state', (s) => {
      this.receivedAt.set(performance.now());
      this.playerState.set(s);
    });
    this.socket.on('player:kicked', () => this.leave('kicked'));
    this.socket.on('game:ended', () => this.leave('ended'));
  }

  /** Reconnect so the server sees the current teacher token. */
  reconnect() {
    this.socket.disconnect();
    this.socket.connect();
  }

  /** Emits an event and waits for the server's answer. Never throws. */
  async call<T = object>(event: keyof ClientToServer, ...args: unknown[]): Promise<Result<T>> {
    try {
      // the typed overloads of emitWithAck don't fit a generic helper
      return (await (this.socket.timeout(6000) as any).emitWithAck(event, ...args)) as Result<T>;
    } catch {
      return { ok: false, error: 'אין חיבור לשרת. בודקים שוב…' };
    }
  }

  async startSession(s: Session) {
    saveSession(s);
    this.gone.set(null);
  }

  /** After a refresh or reconnect, re-attach to the game we were in. */
  async resume(): Promise<boolean> {
    const s = loadSession();
    if (!s) return false;
    const res =
      s.kind === 'host'
        ? await this.call('host:resume', { pin: s.pin, hostToken: s.hostToken })
        : await this.call('player:resume', { pin: s.pin, playerId: s.playerId, token: s.token });
    if (!res.ok && res.error !== 'אין חיבור לשרת. בודקים שוב…') this.leave('ended');
    return res.ok;
  }

  leave(reason: 'ended' | 'kicked' | null = null) {
    clearSession();
    this.hostState.set(null);
    this.playerState.set(null);
    this.gone.set(reason);
  }
}
