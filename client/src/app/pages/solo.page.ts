import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Quiz, QuizQuestion } from '@shared/protocol';
import { SoundService } from '../core/sound.service';
import { keepScreenOn } from '../core/wake-lock';
import { DayChips, Scene, STAGE_NAMES } from '../ui/scene';
import { ANSWER_COLORS, Shape } from '../ui/shape';

type Phase = 'loading' | 'error' | 'start' | 'intro' | 'question' | 'feedback' | 'reveal' | 'end';

interface Played {
  q: QuizQuestion;
  /** shown answers */
  answers: string[];
  /** choice: shown index of the right answer */
  correct: number;
  /** order: shown indexes in the right sequence */
  correctOrder: number[];
}

/** Same speed scoring as the live game (server/src/game.ts). */
function scoreFor(ms: number, limitSec: number, multiplier: number, streak: number) {
  if (multiplier === 0) return 0;
  const factor = Math.min(1, Math.max(0.5, 1 - ms / (limitSec * 1000) / 2));
  return Math.round(1000 * multiplier * factor) + Math.min(Math.max(streak - 1, 0), 5) * 100;
}

function shuffled(n: number) {
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function prepare(q: QuizQuestion): Played {
  const n = q.answers.length;
  let perm = shuffled(n);
  if (q.type === 'order') {
    while (n > 1 && perm.every((v, i) => v === i)) perm = shuffled(n);
    return { q, answers: perm.map((i) => q.answers[i]), correct: -1, correctOrder: [...Array(n).keys()].map((o) => perm.indexOf(o)) };
  }
  return { q, answers: perm.map((i) => q.answers[i]), correct: perm.indexOf(q.correct ?? 0), correctOrder: [] };
}

/** Practice alone on one device: the whole game runs in the browser, no PIN and no teacher. */
@Component({
  selector: 'app-solo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Scene, DayChips, Shape, RouterLink],
  styles: `
    :host { position: fixed; inset: 0; display: block; color: #fff; overflow: auto; }
    main { position: relative; min-height: 100%; max-width: 760px; margin: 0 auto;
      padding: max(16px, env(safe-area-inset-top)) 16px max(28px, env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 14px; }
    header { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .home { color: #fff; font-family: var(--serif); font-weight: 900; font-size: 24px; text-decoration: none; text-shadow: 0 2px 10px rgba(0,0,0,.6); }
    .center { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; text-align: center; }
    .panel { background: rgba(6,7,15,.72); border-radius: 20px; padding: 22px; display: flex; flex-direction: column; gap: 12px; align-items: center; text-align: center; width: 100%; }
    .qcard { padding: 16px 18px; display: flex; flex-direction: column; gap: 8px; }
    .meta { font-size: 14px; color: var(--ink-2); display: flex; justify-content: space-between; }
    .qtext { margin: 0; font-size: clamp(22px, 5vw, 34px); font-weight: 800; line-height: 1.25; }
    .bar { height: 8px; border-radius: 4px; background: #e6e3da; overflow: hidden; } .bar i { display: block; height: 100%; background: var(--ink); transition: width .2s linear; }
    .answers { display: grid; grid-template-columns: 1fr; gap: 10px; }
    @media (min-width: 640px) { .answers { grid-template-columns: 1fr 1fr; } }
    .ans { border: none; border-radius: 16px; color: #fff; font-size: 20px; font-weight: 700; min-height: 68px; display: flex; align-items: center; gap: 14px;
      padding: 10px 16px; text-align: right; box-shadow: 0 5px 0 rgba(0,0,0,.3); }
    .ans[aria-pressed="true"] { box-shadow: 0 0 0 3px #fff, 0 5px 0 rgba(0,0,0,.3); }
    .badge { width: 34px; height: 34px; flex: none; border-radius: 50%; border: 2px dashed rgba(255,255,255,.7); display: grid; place-items: center; font-size: 18px; font-weight: 800; }
    .badge.on { background: #fff; color: var(--ink); border: none; }
    .count { width: 120px; height: 120px; border-radius: 50%; background: var(--gold); color: var(--gold-ink); display: grid; place-items: center; font-size: 60px; font-weight: 800; }
    .verse { font-size: clamp(34px, 9vw, 72px); line-height: 1.15; text-shadow: 0 4px 24px rgba(0,0,0,.7); }
    .shadow { text-shadow: 0 2px 10px rgba(0,0,0,.7); }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; width: 100%; }
    .stats div { background: rgba(255,255,255,.1); border-radius: 14px; padding: 12px 6px; } .stats b { display: block; font-size: 24px; } .stats span { font-size: 13px; color: var(--muted); }
    .row { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
  `,
  template: `
    <app-scene [stage]="stage()" />
    <main>
      <header>
        <a class="home" routerLink="/">בְּרֵאשִׁית</a>
        <div style="display: flex; gap: 8px; align-items: center">
          @if (quiz() && phase() !== 'start') { <div class="pill">{{ score().toLocaleString() }} נק׳</div> }
          <button class="pill" style="border: none; color: #fff; min-height: 40px" (click)="sound.toggleMute()" [attr.aria-pressed]="!sound.muted()" aria-label="צליל">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H3v6h3l5 4z" />
              @if (sound.muted()) { <path d="m22 9-6 6M16 9l6 6" /> } @else { <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /> }
            </svg>
          </button>
        </div>
      </header>

      @switch (phase()) {
        @case ('loading') { <div class="center"><div class="pill">טוענים…</div></div> }
        @case ('error') {
          <div class="center"><div class="panel"><b>{{ error() }}</b><a class="btn btn-gold" routerLink="/">למסך הכניסה</a></div></div>
        }
        @case ('start') {
          <div class="center">
            <div class="panel">
              <div class="serif" style="font-size: 40px">{{ quiz()?.title }}</div>
              @if (quiz()?.subtitle) { <div style="color: var(--muted)">{{ quiz()?.subtitle }}</div> }
              <div>{{ played().length }} שאלות · משחק לבד, בלי קוד</div>
              <label style="display: flex; gap: 8px; align-items: center; font-size: 16px">
                <input type="checkbox" [checked]="timed()" (change)="timed.set(!timed())"> עם שעון (יותר נקודות למי שעונה מהר)
              </label>
              <button class="btn btn-gold" (click)="begin()">התחלה</button>
            </div>
          </div>
        }
        @case ('intro') {
          <div class="center">
            <div class="pill" style="color: var(--gold); font-weight: 700">שאלה {{ qi() + 1 }} מתוך {{ played().length }}{{ cur()?.q?.tag ? ' · ' + cur()?.q?.tag : '' }}</div>
            <div class="shadow" style="font-size: clamp(26px, 6vw, 44px); font-weight: 800">{{ cur()?.q?.text }}</div>
            @if (cur()?.q?.points === 2) { <div class="pill" style="background: var(--gold); color: var(--gold-ink); font-weight: 800">ניקוד כפול!</div> }
            <div class="count">{{ count() }}</div>
          </div>
        }
        @case ('question') {
          <div class="card qcard">
            <div class="meta"><span>שאלה {{ qi() + 1 }} מתוך {{ played().length }}{{ cur()?.q?.tag ? ' · ' + cur()?.q?.tag : '' }}</span>
              @if (timed()) { <span>{{ secondsLeft() }} שנ׳</span> }</div>
            <h1 class="qtext">{{ cur()?.q?.text }}</h1>
            @if (timed()) { <div class="bar"><i [style.width.%]="barPct()"></i></div> }
          </div>
          @if (cur()?.q?.type === 'order') {
            <div class="shadow" style="text-align: center">הקישו על הפריטים לפי הסדר — מה ראשון?</div>
            <div class="answers" style="grid-template-columns: 1fr">
              @for (a of cur()?.answers; track $index) {
                <button class="ans" [style.background]="colors[$index]" (click)="togglePick($index)" [attr.aria-pressed]="picked().includes($index)">
                  <span class="badge" [class.on]="picked().includes($index)">{{ picked().includes($index) ? picked().indexOf($index) + 1 : '' }}</span>
                  <app-shape [index]="$index" [size]="24" /><span style="flex: 1">{{ a }}</span>
                </button>
              }
            </div>
            <div class="row">
              <button class="btn btn-ghost" (click)="picked.set([])" [disabled]="!picked().length">ניקוי</button>
              <button class="btn btn-gold" (click)="submitOrder()" [disabled]="picked().length !== (cur()?.answers?.length ?? 0)">שליחה</button>
            </div>
          } @else {
            <div class="answers">
              @for (a of cur()?.answers; track $index) {
                <button class="ans" [style.background]="colors[$index]" (click)="choose($index)">
                  <app-shape [index]="$index" [size]="30" /><span style="flex: 1">{{ a }}</span>
                </button>
              }
            </div>
          }
        }
        @case ('feedback') {
          <div class="center">
            <div class="panel" [style.background]="lastRight() ? 'rgba(43,122,59,.92)' : 'rgba(176,42,53,.92)'">
              <div style="font-size: 40px; font-weight: 800">{{ lastRight() ? 'נכון!' : (timedOut() ? 'נגמר הזמן' : 'לא הפעם') }}</div>
              @if (lastRight()) {
                <div style="font-size: 30px; font-weight: 800">+ {{ lastPoints().toLocaleString() }}</div>
                @if (streak() > 1) { <div class="pill" style="background: rgba(0,0,0,.25)">רצף: {{ streak() }}</div> }
              } @else {
                <div>התשובה הנכונה: <b>{{ rightText() }}</b></div>
              }
              <button class="btn btn-white" (click)="afterFeedback()">המשך</button>
            </div>
          </div>
        }
        @case ('reveal') {
          <div class="center">
            <div class="pill" style="color: var(--gold); font-weight: 700">{{ stageNames[cur()?.q?.reveal?.stage ?? 0] }}</div>
            <div class="serif verse">{{ cur()?.q?.reveal?.verse }}</div>
            <div class="shadow" style="font-size: 20px">נוסף לעולם: {{ cur()?.q?.reveal?.label }}</div>
            <app-day-chips [stage]="stage()" />
            <button class="btn btn-white" (click)="next()">{{ isLast() ? 'לתוצאות' : 'לשאלה הבאה' }}</button>
          </div>
        }
        @case ('end') {
          <div class="center">
            <div class="panel">
              <div class="serif" style="font-size: 28px; color: var(--gold)">וְהִנֵּה טוֹב מְאֹד</div>
              <div class="stats">
                <div><b>{{ score().toLocaleString() }}</b><span>נקודות</span></div>
                <div><b>{{ correctCount() }}/{{ played().length }}</b><span>נכונות</span></div>
                <div><b>{{ bestStreak() }}</b><span>רצף שיא</span></div>
              </div>
              <div class="row">
                <button class="btn btn-gold" (click)="restart()">עוד פעם</button>
                <a class="btn btn-ghost" routerLink="/">למסך הכניסה</a>
              </div>
            </div>
          </div>
        }
      }
    </main>
  `,
})
export class SoloPage implements OnInit {
  readonly id = input.required<string>();
  protected readonly colors = ANSWER_COLORS;
  protected readonly stageNames = STAGE_NAMES;
  protected readonly phase = signal<Phase>('loading');
  protected readonly error = signal('');
  protected readonly quiz = signal<Quiz | null>(null);
  protected readonly played = signal<Played[]>([]);
  protected readonly qi = signal(0);
  protected readonly stage = signal(0);
  protected readonly score = signal(0);
  protected readonly streak = signal(0);
  protected readonly bestStreak = signal(0);
  protected readonly correctCount = signal(0);
  protected readonly timed = signal(true);
  protected readonly count = signal(3);
  protected readonly msLeft = signal(0);
  protected readonly picked = signal<number[]>([]);
  protected readonly lastRight = signal(false);
  protected readonly lastPoints = signal(0);
  protected readonly timedOut = signal(false);

  protected readonly cur = computed(() => this.played()[this.qi()]);
  protected readonly isLast = computed(() => this.qi() === this.played().length - 1);
  protected readonly limit = computed(() => this.cur()?.q.timeLimit ?? 20);
  protected readonly secondsLeft = computed(() => Math.ceil(this.msLeft() / 1000));
  protected readonly barPct = computed(() => (this.msLeft() / (this.limit() * 1000)) * 100);
  protected readonly rightText = computed(() => {
    const c = this.cur();
    if (!c) return '';
    return c.q.type === 'order' ? c.correctOrder.map((i) => c.answers[i]).join(' ← ') : c.answers[c.correct];
  });

  protected readonly sound = inject(SoundService);
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;

  constructor() {
    keepScreenOn();
    inject(DestroyRef).onDestroy(() => {
      this.stopTimer();
      this.sound.music(null);
    });
  }

  async ngOnInit() {
    try {
      const res = await fetch(`/api/quizzes/${encodeURIComponent(this.id())}/play`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'החידון לא נמצא');
      const quiz = (await res.json()) as Quiz;
      this.quiz.set(quiz);
      this.reset();
      this.phase.set('start');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'שגיאה');
      this.phase.set('error');
    }
  }

  begin() {
    this.sound.music('game');
    this.toIntro();
  }

  choose(i: number) {
    this.finish(i === this.cur()!.correct);
  }

  togglePick(i: number) {
    this.picked.update((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  }

  submitOrder() {
    const want = this.cur()!.correctOrder;
    this.finish(this.picked().every((v, i) => v === want[i]));
  }

  afterFeedback() {
    if (this.cur()?.q.reveal) {
      this.sound.reveal();
      this.stage.update((s) => Math.max(s, this.cur()!.q.reveal!.stage));
      this.phase.set('reveal');
    } else {
      this.next();
    }
  }

  next() {
    if (this.isLast()) {
      this.phase.set('end');
      this.sound.music(null);
      this.sound.fanfare();
      return;
    }
    this.qi.update((i) => i + 1);
    this.toIntro();
  }

  restart() {
    this.sound.music('game');
    this.reset();
    this.toIntro();
  }

  private reset() {
    this.played.set(this.quiz()!.questions.map(prepare));
    this.qi.set(0);
    this.stage.set(0);
    this.score.set(0);
    this.streak.set(0);
    this.bestStreak.set(0);
    this.correctCount.set(0);
  }

  private toIntro() {
    this.picked.set([]);
    this.count.set(3);
    this.phase.set('intro');
    this.stopTimer();
    this.timer = setInterval(() => {
      if (this.count() > 1) this.count.update((c) => c - 1);
      else this.toQuestion();
    }, 1000);
  }

  private toQuestion() {
    this.stopTimer();
    this.phase.set('question');
    this.sound.go();
    this.startedAt = performance.now();
    this.msLeft.set(this.limit() * 1000);
    if (!this.timed()) return;
    this.timer = setInterval(() => {
      const left = this.limit() * 1000 - (performance.now() - this.startedAt);
      this.msLeft.set(Math.max(0, left));
      if (left <= 0) this.finish(false, true);
    }, 100);
  }

  private finish(right: boolean, timedOut = false) {
    if (this.phase() !== 'question') return;
    this.stopTimer();
    const q = this.cur()!.q;
    const ms = performance.now() - this.startedAt;
    let points = 0;
    if (right) {
      this.streak.update((s) => s + 1);
      this.bestStreak.update((b) => Math.max(b, this.streak()));
      this.correctCount.update((c) => c + 1);
      points = this.timed() ? scoreFor(ms, this.limit(), q.points ?? 1, this.streak()) : scoreFor(0, this.limit(), q.points ?? 1, this.streak());
    } else {
      this.streak.set(0);
    }
    this.score.update((s) => s + points);
    this.lastRight.set(right);
    this.lastPoints.set(points);
    this.timedOut.set(timedOut);
    this.phase.set('feedback');
  }

  private stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
