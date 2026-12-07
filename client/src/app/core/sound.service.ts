import { Injectable, signal } from '@angular/core';

/**
 * All sounds are synthesised with the Web Audio API: no audio files to host and no licences to worry about.
 * Browsers only allow audio after a click or key press, so the context is created lazily on the first gesture.
 */
@Injectable({ providedIn: 'root' })
export class SoundService {
  /** all sound off */
  readonly muted = signal(readFlag('bereshit-muted'));
  /** background music off (effects stay) */
  readonly musicOff = signal(readFlag('bereshit-music-off'));
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private loop: ReturnType<typeof setInterval> | null = null;
  private loopStep = 0;
  private style: MusicStyle | null = null;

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
    writeFlag('bereshit-muted', this.muted());
    if (this.master) this.master.gain.value = this.muted() ? 0 : 0.5;
  }

  toggleMusic() {
    this.musicOff.update((m) => !m);
    writeFlag('bereshit-music-off', this.musicOff());
  }

  /**
   * Background music, synthesised and looped:
   * - 'lobby': bright pentatonic arpeggio while people join (and after the podium)
   * - 'game': calm chord pads (D – Bm – G – A) with a soft arpeggio under the questions
   * Calling it with the style already playing does nothing, so it can be called on every state change.
   */
  music(style: MusicStyle | null) {
    if (style === this.style) return;
    this.stopLoop();
    this.style = style;
    if (!style) return;
    this.loopStep = 0;
    if (style === 'lobby') {
      const notes = [392, 440, 523.25, 587.33, 659.25, 587.33, 523.25, 440];
      const bass = [196, 174.61, 220, 196];
      this.loop = setInterval(() => {
        if (this.musicOff()) return;
        const i = this.loopStep++;
        this.tone(notes[i % notes.length], 0, 0.45, 'triangle', 0.1);
        if (i % 4 === 0) this.tone(bass[(i / 4) % bass.length], 0, 1.6, 'sine', 0.14);
      }, 420);
    } else {
      // D, Bm, G, A — each chord lasts 8 steps of 480 ms
      const chords = [
        [146.83, 220, 293.66, 369.99],
        [123.47, 185, 246.94, 293.66],
        [98, 146.83, 196, 246.94],
        [110, 164.81, 220, 277.18],
      ];
      const arp = [0, 1, 2, 3, 2, 1, 2, 3];
      this.loop = setInterval(() => {
        if (this.musicOff()) return;
        const i = this.loopStep++;
        const chord = chords[Math.floor(i / 8) % chords.length];
        const step = i % 8;
        if (step === 0) {
          this.tone(chord[0], 0, 3.8, 'sine', 0.11); // bass
          for (const f of chord.slice(1)) this.tone(f, 0, 3.8, 'sine', 0.03); // pad
        }
        if (step === 4) this.tone(chord[0], 0, 1.6, 'sine', 0.07);
        if (step % 2 === 0) this.tone(chord[arp[step]] * 2, 0, 0.6, 'triangle', 0.035);
      }, 480);
    }
  }

  /** kept for older callers */
  startLobbyMusic() {
    this.music('lobby');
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

export type MusicStyle = 'lobby' | 'game';

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}
