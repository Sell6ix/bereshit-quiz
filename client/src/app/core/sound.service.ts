import { Injectable, signal } from '@angular/core';

/**
 * All sounds are synthesised with the Web Audio API: no audio files to host and no licences to worry about.
 * Browsers only allow audio after a click or key press, so the context is created lazily on the first gesture.
 */
@Injectable({ providedIn: 'root' })
export class SoundService {
  readonly muted = signal(readMuted());
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private loop: ReturnType<typeof setInterval> | null = null;
  private loopStep = 0;

  constructor() {
    const unlock = () => {
      this.ensure();
      void this.ctx?.resume();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
  }

  toggleMute() {
    this.muted.update((m) => !m);
    try {
      localStorage.setItem('bereshit-muted', this.muted() ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (this.master) this.master.gain.value = this.muted() ? 0 : 0.5;
  }

  /** Calm pentatonic arpeggio while waiting in the lobby. */
  startLobbyMusic() {
    if (this.loop) return;
    const notes = [392, 440, 523.25, 587.33, 659.25, 587.33, 523.25, 440];
    const bass = [196, 174.61, 220, 196];
    this.loopStep = 0;
    this.loop = setInterval(() => {
      const i = this.loopStep++;
      this.tone(notes[i % notes.length], 0, 0.45, 'triangle', 0.12);
      if (i % 4 === 0) this.tone(bass[(i / 4) % bass.length], 0, 1.6, 'sine', 0.16);
    }, 420);
  }

  stopLoop() {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
  }

  /** Soft clock tick; `urgent` for the last seconds. */
  tick(urgent: boolean) {
    if (urgent) this.tone(1046.5, 0, 0.08, 'square', 0.08);
    else this.tone(660, 0, 0.05, 'sine', 0.05);
  }

  /** Short "go" before a question. */
  go() {
    this.tone(523.25, 0, 0.12, 'triangle', 0.2);
    this.tone(783.99, 0.12, 0.25, 'triangle', 0.2);
  }

  /** Time is up / results appear. */
  gong() {
    this.tone(220, 0, 1.2, 'sine', 0.25);
    this.tone(330, 0, 1.0, 'sine', 0.12);
  }

  /** A new day of creation appears: rising arpeggio with a long shimmer. */
  reveal() {
    [261.63, 329.63, 392, 523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, i * 0.11, 1.8, 'sine', 0.13));
    this.tone(1567.98, 0.7, 2.2, 'sine', 0.04);
  }

  /** End of the game. */
  fanfare() {
    const seq: [number, number, number][] = [
      [392, 0, 0.18], [392, 0.2, 0.18], [392, 0.4, 0.18], [523.25, 0.6, 0.7], [659.25, 0.95, 0.35], [783.99, 1.3, 1.2],
    ];
    for (const [f, t, d] of seq) this.tone(f, t, d, 'triangle', 0.18);
  }

  private ensure(): boolean {
    if (this.ctx) return true;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return false;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted() ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    return true;
  }

  private tone(freq: number, delay: number, dur: number, type: OscillatorType, vol: number) {
    if (this.muted() || !this.ensure() || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem('bereshit-muted') === '1';
  } catch {
    return false;
  }
}
