import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import QRCode from 'qrcode';
import type { PublicPlayer } from '@shared/protocol';
import { countdown } from '../core/countdown';
import { SoundService } from '../core/sound.service';
import { keepScreenOn } from '../core/wake-lock';
import { loadSession } from '../core/session';
import { SocketService } from '../core/socket.service';
import { Avatar } from '../ui/avatar';
import { DayChips, Scene, STAGE_NAMES } from '../ui/scene';
import { ANSWER_COLORS, Shape } from '../ui/shape';

/** The big shared screen (projector / smartboard). */
@Component({
  selector: 'app-host-game',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Scene, DayChips, Avatar, Shape],
  host: { '(document:keydown)': 'onKey($event)' },
  styles: `
    :host { position: fixed; inset: 0; display: block; color: #fff; overflow: hidden; }
    .ui { position: relative; height: 100%; display: flex; flex-direction: column; gap: 2vh;
      padding: max(3vh, env(safe-area-inset-top)) max(3vw, env(safe-area-inset-right)) max(3vh, env(safe-area-inset-bottom)) max(3vw, env(safe-area-inset-left)); }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
    .top-end { display: flex; gap: 10px; align-items: center; }
    .icon { background: rgba(6,7,15,.6); color: #fff; border: none; border-radius: 999px; padding: 0 16px; min-height: 44px; min-width: 44px; font-size: 15px;
      display: inline-flex; align-items: center; justify-content: center; }
    .grow { flex: 1; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2.4vh; text-align: center; }
    .lobby-card { padding: 3vh 4vw; display: flex; gap: 3vw; align-items: center; text-align: right; }
    .lobby-card img { width: min(22vh, 200px); height: auto; border-radius: 10px; }
    .pin { font-size: clamp(40px, 9vh, 88px); font-weight: 800; letter-spacing: 6px; line-height: 1; }
    .players { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; max-width: 80vw; max-height: 30vh; overflow: auto; }
    .player { background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.25); border-radius: 999px; padding: 4px 16px 4px 4px;
      color: #fff; font-size: 18px; font-weight: 500; display: flex; align-items: center; gap: 10px; }
    .player:hover { background: rgba(194,48,59,.7); }
    .player.off { opacity: .45; }
    .qcard { padding: 2.2vh 2.5vw; display: flex; flex-direction: column; gap: 6px; }
    .qmeta { display: flex; justify-content: space-between; font-size: 16px; font-weight: 500; color: var(--ink-2); }
    .qtext { margin: 0; font-size: clamp(26px, 5.4vh, 52px); font-weight: 800; line-height: 1.2; }
    .bar { height: 8px; border-radius: 4px; background: #e6e3da; overflow: hidden; } .bar i { display: block; height: 100%; background: var(--ink); transition: width .25s linear; }
    .mid { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: space-between; gap: 24px; }
    .timer { width: 15vh; height: 15vh; border-radius: 50%; background: rgba(6,7,15,.75); border: 4px solid var(--gold); display: grid; place-items: center; font-size: 6vh; font-weight: 800; }
    .answered { background: rgba(6,7,15,.7); border-radius: 14px; padding: 12px 20px; text-align: center; } .answered b { display: block; font-size: 5vh; }
    .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .tile { min-height: 12vh; border-radius: 14px; display: flex; align-items: center; gap: 18px; padding: 0 24px; font-size: clamp(18px, 3.6vh, 34px); font-weight: 700;
      box-shadow: 0 6px 0 rgba(0,0,0,.25); transition: opacity .3s; text-align: right; }
    .chart { flex: 1; min-height: 0; display: flex; align-items: flex-end; justify-content: center; gap: 3vw; position: relative; }
    .col { width: 9vw; max-width: 140px; display: flex; flex-direction: column; align-items: center; gap: 6px; transition: opacity .3s; }
    .col .fill { width: 100%; border-radius: 8px 8px 0 0; transition: height .8s; }
    .col .base { width: 100%; height: 5vh; border-radius: 0 0 8px 8px; display: flex; align-items: center; justify-content: center; gap: 8px; }
    .corner { position: absolute; left: 0; bottom: 0; }
    .rows { width: min(860px, 80vw); display: flex; flex-direction: column; gap: 10px; }
    .lrow { height: 8vh; border-radius: 12px; display: flex; align-items: center; gap: 18px; padding: 0 24px; font-size: clamp(18px, 3.4vh, 28px); font-weight: 700; }
    .verse { font-size: clamp(40px, 10vh, 96px); line-height: 1.15; max-width: 90vw; text-shadow: 0 4px 24px rgba(0,0,0,.7); }
    .shadow { text-shadow: 0 2px 10px rgba(0,0,0,.7); }
    .podium { display: flex; align-items: flex-end; gap: 14px; }
    .step { width: min(200px, 16vw); display: flex; flex-direction: column; align-items: center; gap: 8px; font-size: 22px; font-weight: 700; }
    .step .block { width: 100%; border-radius: 14px 14px 0 0; display: grid; place-items: center; font-size: 48px; font-weight: 800; color: var(--gold-ink); }
    .seq { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; max-width: 90vw; }
    .seq-item { display: flex; align-items: center; gap: 10px; border-radius: 14px; padding: 12px 18px; font-size: clamp(18px, 3.2vh, 30px); font-weight: 700; box-shadow: 0 6px 0 rgba(0,0,0,.25); }
    .seq-item .n { width: 34px; height: 34px; border-radius: 50%; background: #fff; color: var(--ink); display: grid; place-items: center; font-weight: 800; }
    .actions { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; }
    /* a phone or a narrow window: everything stacks, nothing is cut off */
    @media (max-width: 700px) {
      :host { overflow: auto; }
      .ui { height: auto; min-height: 100%; gap: 12px;
        padding: max(10px, env(safe-area-inset-top)) 12px max(16px, env(safe-area-inset-bottom)); }
      /* row 1: logo + code + buttons, row 2: the days */
      .top { flex-wrap: wrap; gap: 8px; }
      .top .serif { font-size: 24px !important; }
      app-day-chips { order: 3; flex-basis: 100%; justify-content: center; }
      .top-end { gap: 6px; }
      .top-end .pill { padding: 6px 10px; font-size: 14px; }
      .icon { padding: 0 12px; font-size: 14px; }
      .fs { display: none; } /* phones have no real fullscreen for pages (iPhone), and it's not needed */
      .lobby-card { flex-direction: column; text-align: center; padding: 18px; }
      .pin { font-size: 52px; letter-spacing: 3px; }
      .players { max-height: none; max-width: 100%; }
      .qtext { font-size: 24px; }
      .mid { flex-wrap: wrap; justify-content: center; }
      .timer { width: 84px; height: 84px; font-size: 34px; }
      .tiles { grid-template-columns: 1fr; gap: 8px; }
      .tile { min-height: 56px; font-size: 18px; padding: 0 14px; }
      .chart { min-height: 0; gap: 10px; flex-wrap: wrap; }
      .col { width: 17vw; }
      .corner { position: static; order: 9; flex-basis: 100%; }
      .rows { width: 100%; }
      .lrow { height: 52px; font-size: 17px; padding: 0 12px; gap: 10px; }
      .verse { font-size: 40px; }
      .step { width: 28vw; font-size: 16px; }
      .step .block { font-size: 32px; }
    }
    .toast { position: fixed; z-index: 5; bottom: 20px; left: 50%; transform: translateX(-50%); background: var(--red); color: #fff;
      border-radius: 12px; padding: 12px 20px; font-weight: 700; box-shadow: 0 8px 24px rgba(0,0,0,.4); }
    /* every screen eases in instead of jumping */
    .grow, .qcard, .mid, .chart, .tiles { animation: enter .4s ease both; }
    .tiles { animation-delay: .08s; }
    @keyframes enter { from { opacity: 0; transform: translateY(10px); } }
    .center-msg { margin: auto; text-align: center; display: flex; flex-direction: column; gap: 16px; align-items: center; }
  `,
  template: `
    <app-scene [stage]="state()?.stage ?? 0" />
    @if (toast()) { <div class="toast" role="alert">{{ toast() }}</div> }
    <div class="ui">
      @if (state(); as s) {
        <div class="top">
          <div class="serif shadow" style="font-size: 30px">בְּרֵאשִׁית</div>
          <app-day-chips [stage]="s.stage" />
          <div class="top-end">
            @if (s.phase !== 'lobby') { <div class="pill">קוד: <b style="letter-spacing: 2px">{{ s.pin }}</b></div> }
            <button class="icon" (click)="sound.toggleMute()" [attr.aria-pressed]="!sound.muted()" aria-label="צליל" [title]="sound.muted() ? 'הצליל כבוי' : 'הצליל פועל'">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M11 5 6 9H3v6h3l5 4z" />
                @if (sound.muted()) { <path d="m22 9-6 6M16 9l6 6" /> } @else { <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /> }
              </svg>
            </button>
            <button class="icon" (click)="sound.toggleMusic()" [attr.aria-pressed]="!sound.musicOff()" aria-label="מוזיקה" [title]="sound.musicOff() ? 'המוזיקה כבויה' : 'המוזיקה פועלת'">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" />
                @if (sound.musicOff()) { <path d="M3 3l18 18" /> }
              </svg>
            </button>
            <button class="icon fs" (click)="fullscreen()" aria-label="מסך מלא" title="מסך מלא">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
            </button>
            <button class="icon" (click)="end()">סיום</button>
          </div>
        </div>

        @switch (s.phase) {
          @case ('lobby') {
            <div class="grow">
              <div class="card lobby-card">
                @if (qr()) { <img [src]="qr()" alt="קוד QR להצטרפות"> }
                <div>
                  <div class="serif" style="font-size: 40px">{{ s.quizTitle }}</div>
                  <div style="font-size: 18px; color: var(--ink-2)">היכנסו ל־<b dir="ltr">{{ joinHost }}</b> עם הקוד</div>
                  <div class="pin">{{ s.pin }}</div>
                </div>
              </div>
              <div class="players">
                @for (p of s.players; track p.id) {
                  <button class="player" [class.off]="!p.connected" (click)="kick(p)" [attr.aria-label]="'הוצאת ' + p.nickname">
                    <app-avatar [kind]="p.avatar" [size]="34" /><span><bdi>{{ p.nickname }}</bdi></span>
                  </button>
                } @empty { <div class="pill">מחכים לשחקנים…</div> }
              </div>
              <div class="actions" style="align-items: center">
                <div class="pill">{{ onlineCount() }} מתוך {{ s.players.length }} שחקנים מחוברים</div>
                <button class="btn btn-gold" (click)="cmd('host:start')" [disabled]="!s.players.length || busy()">התחל משחק</button>
              </div>
            </div>
          }
          @case ('intro') {
            <div class="grow">
              <div class="pill" style="color: var(--gold); font-weight: 700; font-size: 20px">שאלה {{ qNum() }} מתוך {{ s.questionCount }}{{ s.question?.tag ? ' · ' + s.question?.tag : '' }}</div>
              <div class="shadow" style="font-size: clamp(30px, 7vh, 64px); font-weight: 800; max-width: 85vw">{{ s.question?.text }}</div>
              @if (s.question?.points === 2) { <div class="pill" style="background: var(--gold); color: var(--gold-ink); font-weight: 800; font-size: 20px">ניקוד כפול!</div> }
              <div class="timer" style="background: var(--gold); color: var(--gold-ink); border: none">{{ introLeft() }}</div>
            </div>
          }
        }

        @if (s.phase === 'question' || s.phase === 'results') {
          <div class="card qcard">
            <div class="qmeta">
              <span>שאלה {{ qNum() }} מתוך {{ s.questionCount }}{{ s.question?.tag ? ' · ' + s.question?.tag : '' }}</span>
              <span>{{ s.question?.type === 'order' ? 'סדרו לפי הסדר · ' : '' }}{{ s.question?.points === 2 ? 'ניקוד כפול' : s.question?.points === 0 ? 'בלי ניקוד' : '' }}</span>
            </div>
            <h2 class="qtext">{{ s.question?.text }}</h2>
            @if (s.phase === 'question' && s.question?.timeLimit) { <div class="bar"><i [style.width.%]="barPct()"></i></div> }
          </div>

          @if (s.phase === 'question') {
            <div class="mid">
              <div class="timer">{{ timeLeft() ?? '∞' }}</div>
              <div style="display: flex; gap: 14px; align-items: center">
                <div class="answered"><b>{{ s.answeredCount }}</b>מתוך {{ onlineCount() }} ענו</div>
                <button class="btn btn-white" (click)="cmd('host:skip')" [disabled]="busy()">דלג</button>
              </div>
            </div>
          } @else if (s.results && s.question?.type === 'order') {
            <div class="chart" style="align-items: center; flex-direction: column; gap: 2.5vh">
              <div style="display: flex; gap: 14px">
                <div class="answered" style="background: var(--green)"><b>{{ s.results.counts[0] }}</b>סידרו נכון</div>
                <div class="answered" style="background: var(--red)"><b>{{ s.results.counts[1] }}</b>טעו בסדר</div>
              </div>
              <div class="seq">
                @for (i of s.results.correctOrder; track i) {
                  <div class="seq-item" [style.background]="colors[i]"><span class="n">{{ $index + 1 }}</span><app-shape [index]="i" [size]="22" />{{ s.question?.answers?.[i] }}</div>
                }
              </div>
              <button class="btn btn-white corner" (click)="cmd('host:next')" [disabled]="busy()">המשך</button>
            </div>
          } @else if (s.results; as r) {
            <div class="chart">
              @for (a of s.question?.answers; track $index) {
                <div class="col" [style.opacity]="$index === r.correct ? 1 : .45">
                  <div class="shadow" style="font-size: 24px; font-weight: 800">{{ r.counts[$index] }}</div>
                  <div class="fill" [style.background]="colors[$index]" [style.height.vh]="2 + (r.counts[$index] / maxCount()) * 20"></div>
                  <div class="base" [style.background]="colors[$index]">
                    <app-shape [index]="$index" [size]="20" />
                    @if ($index === r.correct) {
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="נכון"><path d="M5 12l5 5L20 7"/></svg>
                    }
                  </div>
                </div>
              }
              <button class="btn btn-white corner" (click)="cmd('host:next')" [disabled]="busy()">המשך</button>
            </div>
          }

          @if (s.phase === 'question' || s.question?.type !== 'order') {
          <div class="tiles">
            @for (a of s.question?.answers; track $index) {
              <div class="tile" [style.background]="colors[$index]" [style.opacity]="s.results && $index !== s.results.correct ? .35 : 1">
                <app-shape [index]="$index" [size]="40" />
                <span style="flex: 1">{{ a }}</span>
                @if (s.results && $index === s.results.correct) {
                  <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="תשובה נכונה"><path d="M5 12l5 5L20 7"/></svg>
                }
              </div>
            }
          </div>
          }
        }

        @if (s.phase === 'leaderboard') {
          <div class="grow">
            <div class="card" style="padding: 10px 32px; font-size: 30px; font-weight: 800">טבלת מובילים</div>
            <div class="rows">
              @for (l of s.leaderboard; track l.nickname) {
                <div class="lrow" [style.background]="$first ? 'var(--gold)' : 'rgba(255,255,255,.93)'" [style.color]="$first ? 'var(--gold-ink)' : 'var(--ink)'">
                  <span style="width: 28px; font-weight: 800">{{ l.rank }}</span>
                  <app-avatar [kind]="l.avatar" [size]="44" />
                  <span style="flex: 1"><bdi>{{ l.nickname }}</bdi></span>
                  @if (l.delta) { <span style="font-size: .7em; opacity: .7">+{{ l.delta.toLocaleString() }}</span> }
                  <span style="font-weight: 800">{{ l.score.toLocaleString() }}</span>
                </div>
              }
            </div>
            <button class="btn btn-gold" (click)="cmd('host:next')" [disabled]="busy()">המשך</button>
          </div>
        }

        @if (s.phase === 'reveal' && s.reveal) {
          <div class="grow">
            <div class="pill" style="color: var(--gold); font-weight: 700; font-size: 20px">{{ stageNames[s.reveal.stage] }}</div>
            <div class="serif verse">{{ s.reveal.verse }}</div>
            <div class="shadow" style="font-size: 22px">נוסף לעולם: {{ s.reveal.label }}</div>
            <button class="btn btn-white" style="margin-top: 2vh" (click)="cmd('host:next')" [disabled]="busy()">{{ isLast() ? 'לתוצאות הסופיות' : 'לשאלה הבאה' }}</button>
          </div>
        }

        @if (s.phase === 'podium') {
          <div class="grow">
            <div class="serif shadow" style="font-size: clamp(28px, 5.5vh, 48px)">וַיַּרְא אֱלֹהִים אֶת כָּל אֲשֶׁר עָשָׂה וְהִנֵּה טוֹב מְאֹד</div>
            <div class="podium">
              @for (p of podiumOrder(); track p.rank) {
                <div class="step">
                  <app-avatar [kind]="p.avatar" [size]="p.rank === 1 ? 84 : 64" />
                  <span class="shadow"><bdi>{{ p.nickname }}</bdi></span>
                  <div class="block" [style.height.vh]="p.rank === 1 ? 20 : p.rank === 2 ? 14 : 10"
                       [style.background]="p.rank === 1 ? 'var(--gold)' : p.rank === 2 ? '#c9cfe6' : '#e0a56b'">{{ p.rank }}</div>
                </div>
              }
            </div>
            <div class="actions">
              <button class="btn btn-white" (click)="downloadCsv()">הורדת תוצאות (CSV)</button>
              <button class="btn btn-gold" (click)="newGame()">משחק חדש</button>
            </div>
          </div>
        }
      } @else {
        <div class="center-msg">
          @if (socket.gone()) {
            <div class="serif" style="font-size: 36px">המשחק הסתיים</div>
            <button class="btn btn-gold" (click)="newGame()">משחק חדש</button>
          } @else {
            <div class="pill">{{ socket.connected() ? 'טוענים את המשחק…' : 'מתחברים לשרת…' }}</div>
          }
        </div>
      }
    </div>
  `,
})
export class HostGamePage {
  readonly pin = input.required<string>();
  protected readonly socket = inject(SocketService);
  private readonly router = inject(Router);
  protected readonly state = this.socket.hostState;
  protected readonly colors = ANSWER_COLORS;
  protected readonly stageNames = STAGE_NAMES;
  protected readonly joinHost = location.host;
  protected readonly sound = inject(SoundService);
  protected readonly onlineCount = computed(() => this.state()?.players.filter((p) => p.connected).length ?? 0);
  protected readonly qr = signal('');
  /** a host command is on its way to the server */
  protected readonly busy = signal(false);
  protected readonly toast = signal('');

  protected readonly qNum = computed(() => (this.state()?.question?.index ?? 0) + 1);
  protected readonly isLast = computed(() => this.qNum() === this.state()?.questionCount);
  protected readonly timeLeft = countdown(computed(() => this.state()?.question?.remainingMs), this.socket.receivedAt);
  protected readonly introLeft = countdown(
    computed(() => (this.state()?.phase === 'intro' ? (this.state()?.countdown ?? 0) * 1000 : null)),
    this.socket.receivedAt,
  );
  protected readonly barPct = computed(() => {
    const limit = this.state()?.question?.timeLimit;
    const left = this.timeLeft();
    return limit && left !== null ? Math.round((left / limit) * 100) : 100;
  });
  protected readonly maxCount = computed(() => Math.max(1, ...(this.state()?.results?.counts ?? [1])));
  /** 2nd, 1st, 3rd — classic podium order. */
  protected readonly podiumOrder = computed(() => {
    const p = this.state()?.podium ?? [];
    return [p[1], p[0], p[2]].filter(Boolean);
  });

  constructor() {
    keepScreenOn();
    this.wireSounds();
    const s = loadSession();
    if (!s || s.kind !== 'host') void this.router.navigate(['/host']);
    effect(() => {
      const pin = this.state()?.pin;
      if (!pin) return;
      QRCode.toDataURL(`${location.origin}/?pin=${pin}`, { margin: 1, width: 400 })
        .then((url) => this.qr.set(url))
        .catch(() => this.qr.set(''));
    });
  }

  /** Music in the lobby, a sound for each phase, ticking in the last seconds. */
  private wireSounds() {
    let lastPhase: string | null = null;
    effect(() => {
      const phase = this.state()?.phase ?? null;
      if (phase === lastPhase) return;
      lastPhase = phase;
      if (phase === 'lobby') this.sound.music('lobby');
      else if (phase === 'podium') {
        this.sound.music(null);
        this.sound.fanfare();
        setTimeout(() => this.state()?.phase === 'podium' && this.sound.music('lobby'), 2600);
      } else if (phase) this.sound.music('game');
      if (phase === 'question') this.sound.go();
      if (phase === 'results') this.sound.gong();
      if (phase === 'reveal') this.sound.reveal();
    });
    let lastLeft: number | null = null;
    effect(() => {
      const left = this.state()?.phase === 'question' ? this.timeLeft() : null;
      if (left !== null && left !== lastLeft && left > 0 && left <= 10) this.sound.tick(left <= 5);
      lastLeft = left;
    });
    inject(DestroyRef).onDestroy(() => this.sound.music(null));
  }

  /**
   * Sends a host command once: buttons are locked until the server answers, and the command carries the
   * screen it was pressed on, so a double click or a key press + click can never skip a screen.
   */
  async cmd(event: 'host:start' | 'host:next' | 'host:skip') {
    if (this.busy()) return;
    const s = this.state();
    this.busy.set(true);
    const res = event === 'host:start'
      ? await this.socket.call(event)
      : await this.socket.call(event, { from: s?.phase, q: s?.question?.index ?? 0 });
    this.busy.set(false);
    if (!res.ok) this.flash(res.error);
  }

  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  private flash(msg: string) {
    this.toast.set(msg);
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.toast.set(''), 3500);
  }

  async kick(p: PublicPlayer) {
    if (confirm(`להוציא את ${p.nickname} מהמשחק?`)) await this.socket.call('host:kick', { playerId: p.id });
  }

  async end() {
    if (this.state()?.phase !== 'podium' && !confirm('לסיים את המשחק לכולם?')) return;
    await this.socket.call('host:end');
    this.newGame();
  }

  newGame() {
    this.socket.leave();
    void this.router.navigate(['/host']);
  }

  fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  }

  /** Space / Enter / → moves the game on, like a clicker. */
  onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t.closest('button, input, select, textarea, a')) return;
    if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'ArrowLeft') return;
    const phase = this.state()?.phase;
    if (!phase || phase === 'podium') return;
    e.preventDefault();
    void this.cmd(phase === 'lobby' ? 'host:start' : 'host:next');
  }

  downloadCsv() {
    const s = this.state();
    if (!s?.report) return;
    // Excel runs cells that start with = + - @ as formulas ("CSV injection"): a nickname like
    // =HYPERLINK(...) must stay plain text, so such values get a leading apostrophe.
    const esc = (v: string | number) => {
      let t = String(v);
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
      return `"${t.replace(/"/g, '""')}"`;
    };
    const lines = [
      ['מקום', 'כינוי', 'נקודות', 'תשובות נכונות', 'רצף שיא'].map(esc).join(','),
      ...s.report.map((r, i) => [i + 1, r.nickname, r.score, r.correctCount, r.bestStreak].map(esc).join(',')),
      '',
      ['שאלה', 'אחוז נכונות'].map(esc).join(','),
      ...(s.questionStats ?? []).map((q) => [q.text, q.correctPct + '%'].map(esc).join(',')),
    ];
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bereshit-${s.pin}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
