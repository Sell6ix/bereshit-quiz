import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AVATAR_LABELS, AVATARS, type AvatarKind } from '@shared/protocol';
import { countdown } from '../core/countdown';
import { keepScreenOn } from '../core/wake-lock';
import { loadSession } from '../core/session';
import { SocketService } from '../core/socket.service';
import { Avatar } from '../ui/avatar';
import { DayChips } from '../ui/scene';
import { ANSWER_COLORS, Shape, SHAPE_NAMES } from '../ui/shape';

/** Everything a player sees on the phone, driven by the server's PlayerState. */
@Component({
  selector: 'app-play',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, Shape, DayChips],
  host: { '[style.background]': 'bg()' },
  styles: `
    :host { display: flex; justify-content: center; min-height: 100dvh; transition: background .4s; }
    main { width: 100%; max-width: 520px; display: flex; flex-direction: column; gap: 14px; min-height: 100dvh;
      padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(20px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left)); }
    header { display: flex; justify-content: space-between; align-items: center; }
    .me { display: flex; align-items: center; gap: 10px; font-weight: 700; }
    .score { background: rgba(0,0,0,.25); border-radius: 999px; padding: 8px 14px; font-weight: 700; }
    .center { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; text-align: center; }
    .big { font-size: 36px; font-weight: 800; line-height: 1.2; }
    .sub { color: rgba(255,255,255,.8); font-size: 17px; }
    .q { background: #fff; color: var(--ink); border-radius: 14px; padding: 14px 16px; font-size: 20px; font-weight: 700; line-height: 1.3; }
    .answers { flex: 1; display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 1fr; gap: 12px; min-height: 320px; }
    .answers.one-col { grid-template-columns: 1fr; }
    /* with text on the phone: shape at the start, text next to it, like a list */
    .answers.one-col .ans { flex-direction: row; justify-content: flex-start; text-align: right; padding: 12px 18px; gap: 14px; font-size: 20px; }
    .ans { border: none; border-radius: 18px; color: #fff; font-size: 19px; font-weight: 700; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 10px; padding: 12px; box-shadow: 0 6px 0 rgba(0,0,0,.3); }
    .ans:active { transform: translateY(3px); box-shadow: 0 3px 0 rgba(0,0,0,.3); }
    .circle { width: 112px; height: 112px; border-radius: 50%; background: #fff; display: grid; place-items: center; }
    .count { width: 120px; height: 120px; border-radius: 50%; background: #fff; color: var(--blue); display: grid; place-items: center; font-size: 60px; font-weight: 800; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; width: 100%; }
    .stats div { background: rgba(255,255,255,.1); border-radius: 14px; padding: 12px 6px; }
    .stats b { display: block; font-size: 24px; }
    .stats span { font-size: 13px; color: var(--muted); }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; justify-items: center; }
    .pick { width: 70px; height: 70px; padding: 3px; border-radius: 50%; background: transparent; border: 3px solid transparent; display: grid; place-items: center; }
    .pick[aria-pressed="true"] { border-color: var(--gold); }
    .note { background: rgba(0,0,0,.25); border-radius: 16px; padding: 14px; text-align: center; font-size: 15px; }
    .dots { display: flex; gap: 8px; } .dots i { width: 12px; height: 12px; border-radius: 50%; background: var(--gold); animation: pulse 1.2s infinite; }
    .dots i:nth-child(2) { animation-delay: .2s } .dots i:nth-child(3) { animation-delay: .4s }
    @keyframes pulse { 50% { opacity: .25 } }
    .order-list { display: flex; flex-direction: column; gap: 10px; flex: 1; }
    .order-item { border: none; border-radius: 16px; color: #fff; font-size: 19px; font-weight: 700; min-height: 64px;
      display: flex; align-items: center; gap: 12px; padding: 10px 14px; text-align: right; box-shadow: 0 5px 0 rgba(0,0,0,.3); }
    .order-item[aria-pressed="true"] { box-shadow: 0 0 0 3px #fff, 0 5px 0 rgba(0,0,0,.3); }
    .badge { width: 36px; height: 36px; flex: none; border-radius: 50%; border: 2px dashed rgba(255,255,255,.7); display: grid; place-items: center; font-size: 20px; font-weight: 800; }
    .badge.on { background: #fff; color: var(--ink); border: none; }
    .sent { margin: 0; padding: 0 24px 0 0; text-align: right; font-size: 20px; line-height: 1.7; }
    .center, .answers, .order-list, .q { animation: enter .35s ease both; }
    @keyframes enter { from { opacity: 0; transform: translateY(8px); } }
    .offline { position: fixed; top: 0; left: 0; right: 0; background: var(--red); text-align: center; padding: 6px; font-size: 14px; z-index: 5; }
  `,
  template: `
    @if (!socket.connected()) { <div class="offline" role="status">מתחברים מחדש…</div> }
    <div class="sr-only" aria-live="polite">{{ announce() }}</div>
    <main>
      @if (socket.gone(); as why) {
        <div class="center">
          <div class="big">{{ why === 'kicked' ? 'הוצאת מהמשחק' : 'המשחק הסתיים' }}</div>
          <button class="btn btn-gold" (click)="home()">למסך הכניסה</button>
        </div>
      } @else if (s(); as s) {
        @if (s.phase !== 'lobby' && s.phase !== 'podium') {
          <header>
            <div class="me"><app-avatar [kind]="s.me.avatar" [size]="40" /><bdi>{{ s.me.nickname }}</bdi></div>
            <div class="score">{{ s.me.score.toLocaleString() }}</div>
          </header>
        }
        @switch (s.phase) {
          @case ('lobby') {
            <div class="center">
              <app-avatar [kind]="s.me.avatar" [size]="150" />
              <div class="big">את/ה בפנים, <bdi>{{ s.me.nickname }}</bdi>!</div>
              <div class="sub">רואים את השם שלך על המסך הגדול?</div>
              <div class="dots" aria-hidden="true"><i></i><i></i><i></i></div>
              <div class="sub">מחכים שהמנחה יתחיל…</div>
            </div>
            @if (changing()) {
              <div class="grid" role="group" aria-label="דמויות">
                @for (a of avatars; track a) {
                  <button class="pick" [attr.aria-pressed]="a === s.me.avatar" [attr.aria-label]="labels[a]" (click)="setAvatar(a)">
                    <app-avatar [kind]="a" [size]="58" />
                  </button>
                }
              </div>
            }
            <button class="btn btn-ghost" (click)="changing.set(!changing())">{{ changing() ? 'סגירה' : 'החלפת דמות' }}</button>
          }
          @case ('intro') {
            <div class="center">
              <div class="pill" style="background: rgba(0,0,0,.25); font-weight: 700">שאלה {{ s.questionIndex + 1 }} מתוך {{ s.questionCount }}{{ s.question?.tag ? ' · ' + s.question?.tag : '' }}</div>
              @if (s.question?.text) { <div class="big" style="font-size: 30px">{{ s.question?.text }}</div> }
              @if (s.question?.points === 2) { <div class="pill" style="background: var(--gold); color: var(--gold-ink); font-weight: 800">ניקוד כפול!</div> }
              <div class="count">{{ introLeft() }}</div>
              <div class="sub">היכונו…</div>
            </div>
          }
          @case ('question') {
            @if (s.question?.type === 'order') {
              @if (!s.myOrder) {
                <div style="display: flex; justify-content: space-between; font-size: 15px">
                  <span>שאלה {{ s.questionIndex + 1 }} מתוך {{ s.questionCount }}</span>
                  @if (timeLeft() !== null) { <span aria-live="off">{{ timeLeft() }} שנ׳</span> }
                </div>
                <div class="q">{{ s.question?.text }}</div>
                <div class="sub" style="text-align: center">הקישו על הפריטים לפי הסדר — מה ראשון?</div>
                <div class="order-list">
                  @for (item of s.question?.answers; track $index) {
                    <button class="order-item" [style.background]="colors[$index]" (click)="togglePick($index)"
                            [attr.aria-pressed]="picked().includes($index)" [disabled]="sending()">
                      <span class="badge" [class.on]="picked().includes($index)">{{ picked().includes($index) ? picked().indexOf($index) + 1 : '' }}</span>
                      <app-shape [index]="$index" [size]="26" />
                      <span style="flex: 1">{{ item }}</span>
                    </button>
                  }
                </div>
                <div style="display: flex; gap: 10px">
                  <button class="btn btn-ghost" style="flex: 1" (click)="picked.set([])" [disabled]="!picked().length">ניקוי</button>
                  <button class="btn btn-gold" style="flex: 2" (click)="sendOrder()" [disabled]="picked().length !== (s.question?.answerCount ?? 0) || sending()">שליחה</button>
                </div>
                @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
              } @else {
                <div class="center">
                  <div class="big">הסדר נשלח</div>
                  <ol class="sent">
                    @for (i of s.myOrder; track i) { <li>{{ s.question?.answers?.[i] }}</li> }
                  </ol>
                  <div class="sub">מחכים לשאר השחקנים…</div>
                </div>
              }
            } @else if (s.myAnswer === null || s.myAnswer === undefined) {
              <div style="display: flex; justify-content: space-between; font-size: 15px">
                <span>שאלה {{ s.questionIndex + 1 }} מתוך {{ s.questionCount }}</span>
                @if (timeLeft() !== null) { <span aria-live="off">{{ timeLeft() }} שנ׳</span> }
              </div>
              @if (s.question?.text) { <div class="q">{{ s.question?.text }}</div> }
              <div class="answers" [class.one-col]="!!s.question?.answers">
                @for (i of answerIdx(); track i) {
                  <button class="ans" [style.background]="colors[i]" (click)="answer(i)" [disabled]="sending()"
                          [attr.aria-label]="s.question?.answers?.[i] ?? shapeNames[i]">
                    <app-shape [index]="i" [size]="s.question?.answers ? 34 : 70" />
                    @if (s.question?.answers) { <span>{{ s.question?.answers?.[i] }}</span> }
                  </button>
                }
              </div>
              @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
            } @else {
              <div class="center">
                <div class="circle" [style.background]="colors[s.myAnswer]" style="border-radius: 22px"><app-shape [index]="s.myAnswer" [size]="64" /></div>
                <div class="big">התשובה נשלחה</div>
                @if (s.answeredInMs !== null && s.answeredInMs !== undefined) {
                  <div class="sub">ענית תוך {{ (s.answeredInMs / 1000).toFixed(1) }} שניות</div>
                }
                <div class="sub">מחכים לשאר השחקנים…</div>
              </div>
            }
          }
          @case ('podium') {
            @if (s.final; as f) {
              <div class="center">
                <div class="serif" style="font-size: 26px; color: var(--gold)">וְהִנֵּה טוֹב מְאֹד</div>
                <app-avatar [kind]="s.me.avatar" [size]="130" />
                <div style="font-size: 64px; font-weight: 800; line-height: 1">{{ f.rank }}</div>
                <div style="font-size: 22px; font-weight: 700">מקום {{ f.rank }} מתוך {{ f.playerCount }}, <bdi>{{ s.me.nickname }}</bdi>!</div>
                <div class="stats">
                  <div><b>{{ f.score.toLocaleString() }}</b><span>נקודות</span></div>
                  <div><b>{{ f.correctCount }}/{{ s.questionCount }}</b><span>נכונות</span></div>
                  <div><b>{{ f.bestStreak }}</b><span>רצף שיא</span></div>
                </div>
              </div>
              <button class="btn btn-gold" (click)="home()">משחק נוסף</button>
            }
          }
          @default {
            <!-- results, leaderboard, reveal: show my result for the last question -->
            @if (s.lastResult; as r) {
              <div class="center">
                <div class="circle">
                  @if (r.correct) {
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#2B7A3B" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>
                  } @else {
                    <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#B02A35" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
                  }
                </div>
                <div class="big" style="font-size: 40px">{{ r.correct ? 'נכון!' : 'לא הפעם' }}</div>
                @if (r.correct) {
                  @if (r.streak > 1) { <div class="pill" style="background: rgba(0,0,0,.25); font-weight: 700">רצף תשובות נכונות: {{ r.streak }}</div> }
                  <div style="font-size: 34px; font-weight: 800">+ {{ r.points.toLocaleString() }}</div>
                } @else {
                  <div class="pill" style="background: rgba(0,0,0,.25)">התשובה הנכונה: {{ r.correctText }}</div>
                }
                <div style="font-size: 18px">מקום {{ s.me.rank }}</div>
              </div>
              <div class="note">
                @if (s.phase === 'reveal') { הסתכלו על המסך הגדול — משהו חדש נברא } @else { מחכים לשאלה הבאה… }
              </div>
            } @else {
              <div class="center"><div class="big">הצטרפת באמצע — השאלה הבאה בדרך</div></div>
            }
            <app-day-chips style="align-self: center" [stage]="s.questionIndex + (s.phase === 'reveal' ? 1 : 0)" />
          }
        }
      } @else {
        <div class="center"><div class="dots" aria-hidden="true"><i></i><i></i><i></i></div><div class="sub">מתחברים למשחק…</div></div>
      }
    </main>
  `,
})
export class PlayPage {
  protected readonly socket = inject(SocketService);
  private readonly router = inject(Router);
  protected readonly s = this.socket.playerState;
  protected readonly colors = ANSWER_COLORS;
  protected readonly shapeNames = SHAPE_NAMES;
  protected readonly avatars = AVATARS;
  protected readonly labels = AVATAR_LABELS;
  protected readonly changing = signal(false);
  /** order questions: answer indexes tapped so far, first to last */
  protected readonly picked = signal<number[]>([]);
  protected readonly sending = signal(false);
  protected readonly error = signal('');

  protected readonly timeLeft = countdown(computed(() => this.s()?.question?.remainingMs), this.socket.receivedAt);
  protected readonly introLeft = countdown(
    computed(() => (this.s()?.phase === 'intro' ? (this.s()?.countdown ?? 0) * 1000 : null)),
    this.socket.receivedAt,
  );
  protected readonly answerIdx = computed(() => [...Array(this.s()?.question?.answerCount ?? 0).keys()]);

  protected readonly bg = computed(() => {
    const s = this.s();
    if (!s) return 'var(--night-2)';
    if (s.phase === 'intro') return 'var(--blue)';
    if (s.phase === 'question') return (s.myAnswer ?? s.myOrder ?? null) !== null ? '#3B2F73' : 'var(--night-2)';
    if (s.phase === 'results' || s.phase === 'leaderboard' || s.phase === 'reveal') {
      if (!s.lastResult) return 'var(--night-2)';
      return s.lastResult.correct ? 'var(--green)' : '#B02A35';
    }
    return 'var(--night-2)';
  });

  /** Short text for screen readers when the screen changes. */
  protected readonly announce = computed(() => {
    const s = this.s();
    if (!s) return '';
    switch (s.phase) {
      case 'lobby': return 'נכנסת למשחק. מחכים שהמנחה יתחיל';
      case 'intro': return `שאלה ${s.questionIndex + 1} מתחילה`;
      case 'question': return (s.myAnswer ?? s.myOrder ?? null) === null ? 'אפשר לענות' : 'התשובה נשלחה';
      case 'podium': return s.final ? `המשחק הסתיים. מקום ${s.final.rank}` : 'המשחק הסתיים';
      default: return s.lastResult ? (s.lastResult.correct ? `נכון! ${s.lastResult.points} נקודות` : 'לא נכון') : '';
    }
  });

  constructor() {
    keepScreenOn();
    if (!loadSession() && !this.s()) void this.router.navigate(['/']);
    effect(() => {
      this.s(); // a new state clears any old error
      this.error.set('');
    });
    let lastQ = -1;
    effect(() => {
      const s = this.s();
      const q = s?.phase === 'question' ? s.questionIndex : -1;
      if (q !== lastQ) this.picked.set([]); // new question → empty sequence
      lastQ = q;
    });
  }

  async answer(index: number) {
    this.sending.set(true);
    const res = await this.socket.call('player:answer', { index });
    this.sending.set(false);
    if (!res.ok) this.error.set(res.error);
  }

  togglePick(i: number) {
    this.picked.update((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  }

  async sendOrder() {
    this.sending.set(true);
    const res = await this.socket.call('player:answer', { order: this.picked() });
    this.sending.set(false);
    if (!res.ok) this.error.set(res.error);
  }

  async setAvatar(avatar: AvatarKind) {
    await this.socket.call('player:avatar', { avatar });
    this.changing.set(false);
  }

  home() {
    this.socket.leave();
    void this.router.navigate(['/']);
  }
}
