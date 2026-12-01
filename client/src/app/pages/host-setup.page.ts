import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DEFAULT_SETTINGS, type GameSettings, type QuizSummary } from '@shared/protocol';
import { SocketService } from '../core/socket.service';
import { loadSession } from '../core/session';
import { Scene } from '../ui/scene';

interface Option { key: keyof GameSettings; title: string; sub: string }

/** Host home: pick a quiz, set options, open the lobby. */
@Component({
  selector: 'app-host-setup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Scene, RouterLink],
  styles: `
    :host { display: block; min-height: 100dvh; background: var(--paper); color: var(--ink); }
    header { display: flex; justify-content: space-between; align-items: center; padding: 14px 32px; background: #fff; border-bottom: 1px solid var(--line); }
    header a { color: var(--ink-2); font-size: 15px; }
    .wrap { max-width: 1240px; margin: 0 auto; padding: 28px 24px; display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
    .box { background: #fff; border: 1px solid var(--line); border-radius: 18px; padding: 24px; min-width: 0; display: flex; flex-direction: column; gap: 16px; }
    .main { flex: 999 1 520px; } .side { flex: 1 1 360px; }
    .preview { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 12px; overflow: hidden; }
    .quiz { text-align: right; border: 2px solid var(--line); background: #fff; border-radius: 14px; padding: 14px 16px; color: var(--ink); }
    .quiz[aria-pressed="true"] { border-color: var(--ink); background: #fff7dc; }
    .quiz b { display: block; font-size: 18px; } .quiz span { color: var(--ink-2); font-size: 14px; }
    h1 { margin: 0; font-size: 32px; } h2 { margin: 0; font-size: 22px; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 0; border-bottom: 1px solid #ece8dd; }
    .row b { display: block; font-size: 16px; } .row span { font-size: 13px; color: var(--ink-2); }
    .switch { flex: none; width: 52px; height: 30px; border-radius: 999px; border: none; background: #b9b5aa; position: relative; padding: 0; }
    .switch::after { content: ''; position: absolute; top: 3px; right: 3px; width: 24px; height: 24px; border-radius: 50%; background: #fff; transition: right .2s; }
    .switch[aria-checked="true"] { background: var(--green); } .switch[aria-checked="true"]::after { right: 25px; }
    .error { color: var(--red); }
  `,
  template: `
    <header>
      <div class="serif" style="font-size: 28px">בְּרֵאשִׁית</div>
      <a routerLink="/">כניסה כשחקן</a>
    </header>
    <div class="wrap">
      <section class="box main">
        <div class="preview"><app-scene [stage]="7" /></div>
        <h1>הפעלת משחק</h1>
        @for (q of quizzes(); track q.id) {
          <button class="quiz" [attr.aria-pressed]="q.id === quizId()" (click)="quizId.set(q.id)">
            <b>{{ q.title }}</b><span>{{ q.subtitle }} · {{ q.questionCount }} שאלות</span>
          </button>
        } @empty {
          <div style="color: var(--ink-2)">{{ socket.connected() ? 'טוענים חידונים…' : 'מתחברים לשרת…' }}</div>
        }
      </section>
      <section class="box side">
        <h2>הגדרות</h2>
        <div>
          @for (o of options; track o.key) {
            <div class="row">
              <div><b>{{ o.title }}</b><span>{{ o.sub }}</span></div>
              <button class="switch" role="switch" [attr.aria-checked]="settings()[o.key]" [attr.aria-label]="o.title" (click)="toggle(o.key)"></button>
            </div>
          }
        </div>
        @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
        <button class="btn btn-dark" (click)="create()" [disabled]="!quizId() || busy()">פתיחת לובי</button>
      </section>
    </div>
  `,
})
export class HostSetupPage implements OnInit {
  protected readonly socket = inject(SocketService);
  private readonly router = inject(Router);
  protected readonly quizzes = signal<QuizSummary[]>([]);
  protected readonly quizId = signal<string | null>(null);
  protected readonly settings = signal<GameSettings>({ ...DEFAULT_SETTINGS });
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected readonly options: Option[] = [
    { key: 'shuffleAnswers', title: 'ערבוב סדר התשובות', sub: 'מונע ניחוש לפי מיקום' },
    { key: 'showQuestionOnDevices', title: 'שאלות על מסך הטלפון', sub: 'למי שלא רואה טוב את המקרן' },
    { key: 'friendlyNicknames', title: 'מחולל כינויים', sub: 'השרת נותן שמות מנומסים במקום כינוי חופשי' },
    { key: 'unlimitedTime', title: 'בלי הגבלת זמן', sub: 'דיוק במקום מהירות' },
  ];

  async ngOnInit() {
    const s = loadSession();
    if (s?.kind === 'host') {
      void this.router.navigate(['/host', s.pin]);
      return;
    }
    for (let i = 0; i < 20 && !this.quizzes().length; i++) {
      const res = await this.socket.call<{ quizzes: QuizSummary[] }>('quiz:list');
      if (res.ok) {
        this.quizzes.set(res.quizzes);
        this.quizId.set(res.quizzes[0]?.id ?? null);
      } else {
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }

  toggle(key: keyof GameSettings) {
    this.settings.update((s) => ({ ...s, [key]: !s[key] }));
  }

  async create() {
    this.busy.set(true);
    const res = await this.socket.call<{ pin: string; hostToken: string }>('host:create', {
      quizId: this.quizId(), settings: this.settings(),
    });
    this.busy.set(false);
    if (!res.ok) return this.error.set(res.error);
    await this.socket.startSession({ kind: 'host', pin: res.pin, hostToken: res.hostToken });
    await this.router.navigate(['/host', res.pin]);
  }
}
