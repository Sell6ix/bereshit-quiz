import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TeacherService, type MyQuiz, type Report } from '../core/teacher.service';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize(o: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string }): void;
          renderButton(el: HTMLElement, o: Record<string, unknown>): void;
        };
      };
    };
  }
}

let gsiLoading: Promise<void> | null = null;
function loadGoogleScript(): Promise<void> {
  gsiLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Google script failed'));
    document.head.appendChild(s);
  });
  return gsiLoading;
}

/** Teacher area: sign in, my quizzes, saved game reports. */
@Component({
  selector: 'app-teacher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FormsModule],
  styles: `
    :host { display: block; min-height: 100dvh; background: var(--paper); color: var(--ink); }
    header { display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: center; padding: 14px 24px; background: #fff; border-bottom: 1px solid var(--line); }
    header a, header button.link { color: var(--ink-2); font-size: 15px; background: none; border: none; text-decoration: underline; padding: 0; }
    .wrap { max-width: 1000px; margin: 0 auto; padding: 24px 18px; display: flex; flex-direction: column; gap: 18px; }
    .box { background: #fff; border: 1px solid var(--line); border-radius: 18px; padding: 22px; display: flex; flex-direction: column; gap: 14px; }
    h1 { margin: 0; font-size: 30px; } h2 { margin: 0; font-size: 22px; }
    .tabs { display: flex; gap: 6px; }
    .tabs button { border: none; background: transparent; border-radius: 10px; padding: 10px 16px; font-weight: 500; font-size: 16px; color: var(--ink); }
    .tabs button[aria-selected="true"] { background: #ece8dd; font-weight: 800; }
    .list { display: flex; flex-direction: column; gap: 10px; }
    .item { border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
    .item b { font-size: 18px; } .item small { color: var(--ink-2); display: block; }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; }
    .sm { border: 2px solid var(--ink); background: #fff; color: var(--ink); border-radius: 10px; padding: 8px 14px; font-weight: 700; font-size: 14px; text-decoration: none; }
    .sm.dark { background: var(--ink); color: #fff; }
    .sm.danger { border-color: var(--red); color: var(--red); }
    .muted { color: var(--ink-2); }
    .err { color: var(--red); font-weight: 700; }
    table { width: 100%; border-collapse: collapse; font-size: 15px; } th, td { text-align: right; padding: 8px 6px; border-bottom: 1px solid #ece8dd; }
    .scroll { overflow-x: auto; }
    .dev { display: flex; gap: 8px; } .dev input { flex: 1; height: 44px; border: 2px solid var(--line); border-radius: 10px; padding: 0 12px; font-size: 16px; }
  `,
  template: `
    <header>
      <a routerLink="/" class="serif" style="font-size: 26px; color: var(--ink); text-decoration: none">בְּרֵאשִׁית</a>
      <nav style="display: flex; gap: 16px; align-items: center">
        <a routerLink="/host">הפעלת משחק</a>
        @if (t.me()) { <span class="muted">{{ t.me()?.name }}</span><button class="link" (click)="t.logout()">יציאה</button> }
      </nav>
    </header>
    <div class="wrap">
      @if (!t.ready()) {
        <div class="muted">טוענים…</div>
      } @else if (!t.config()?.accounts) {
        <div class="box">
          <h1>כניסת מורים</h1>
          <p class="muted" style="margin: 0">החשבונות עוד לא הופעלו בשרת הזה, ולכן אי אפשר לשמור חידונים ודוחות. אפשר כבר עכשיו להפעיל את חידון בראשית לכיתה.</p>
          <a class="btn btn-dark" routerLink="/host">הפעלת משחק</a>
        </div>
      } @else if (!t.me()) {
        <div class="box" style="align-items: center; text-align: center">
          <h1>כניסת מורים</h1>
          <p class="muted" style="margin: 0">כדי ליצור חידונים משלכם ולשמור דוחות מהמשחקים. תלמידים לא צריכים חשבון.</p>
          @if (t.config()?.googleClientId) { <div #gbtn></div> }
          @if (t.config()?.devLogin) {
            <form class="dev" (ngSubmit)="devLogin()">
              <input name="devname" [(ngModel)]="devName" placeholder="שם (כניסת פיתוח)" aria-label="שם לכניסת פיתוח">
              <button class="sm dark" type="submit">כניסה</button>
            </form>
          }
          @if (error()) { <div class="err" role="alert">{{ error() }}</div> }
        </div>
      } @else {
        <h1>שלום, {{ t.me()?.name }}</h1>
        <div class="tabs" role="tablist">
          <button role="tab" [attr.aria-selected]="tab() === 'quizzes'" (click)="tab.set('quizzes')">החידונים שלי</button>
          <button role="tab" [attr.aria-selected]="tab() === 'reports'" (click)="tab.set('reports'); loadReports()">דוחות</button>
        </div>
        @if (error()) { <div class="err" role="alert">{{ error() }}</div> }

        @if (tab() === 'quizzes') {
          <div class="box">
            <div class="acts">
              <a class="sm dark" routerLink="/teacher/quiz/new">+ חידון חדש</a>
              <a class="sm" routerLink="/teacher/quiz/new" [queryParams]="{ from: 'bereshit' }">עותק של חידון בראשית</a>
            </div>
            <div class="list">
              @for (q of quizzes(); track q.id) {
                <div class="item">
                  <div><b>{{ q.title }}</b><small>{{ q.subtitle ? q.subtitle + ' · ' : '' }}{{ q.questionCount }} שאלות</small></div>
                  <div class="acts">
                    <a class="sm dark" routerLink="/host" [queryParams]="{ quiz: q.id }">הפעלה לכיתה</a>
                    <a class="sm" [routerLink]="['/teacher/quiz', q.id]">עריכה</a>
                    <button class="sm" (click)="copyLink(q)">{{ copied() === q.id ? 'הקישור הועתק' : 'קישור לתרגול לבד' }}</button>
                    <button class="sm danger" (click)="remove(q)">מחיקה</button>
                  </div>
                </div>
              } @empty {
                <div class="muted">עוד אין חידונים. התחילו מחידון חדש או מעותק של חידון בראשית.</div>
              }
            </div>
          </div>
        } @else {
          <div class="box">
            <div class="list">
              @for (r of reports(); track r.id) {
                <div class="item" style="flex-direction: column; align-items: stretch">
                  <div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; align-items: center">
                    <div><b>{{ r.quizTitle }}</b><small>{{ date(r.playedAt) }} · {{ r.data.players.length }} שחקנים · ממוצע {{ avg(r) }}% נכונות</small></div>
                    <div class="acts">
                      <button class="sm" (click)="open.set(open() === r.id ? null : r.id)">{{ open() === r.id ? 'סגירה' : 'פרטים' }}</button>
                      <button class="sm" (click)="csv(r)">CSV</button>
                      <button class="sm danger" (click)="removeReport(r)">מחיקה</button>
                    </div>
                  </div>
                  @if (open() === r.id) {
                    <div class="scroll">
                      <table>
                        <thead><tr><th>מקום</th><th>כינוי</th><th>נקודות</th><th>נכונות</th></tr></thead>
                        <tbody>@for (p of r.data.players; track $index) { <tr><td>{{ $index + 1 }}</td><td><bdi>{{ p.nickname }}</bdi></td><td>{{ p.score }}</td><td>{{ p.correctCount }}</td></tr> }</tbody>
                      </table>
                      <table style="margin-top: 10px">
                        <thead><tr><th>שאלה</th><th>אחוז נכונות</th></tr></thead>
                        <tbody>@for (q of r.data.questions; track $index) {
                          <tr><td>{{ q.text }}</td><td [style.color]="q.correctPct < 50 ? 'var(--red)' : 'inherit'">{{ q.correctPct }}%</td></tr>
                        }</tbody>
                      </table>
                    </div>
                  }
                </div>
              } @empty {
                <div class="muted">עוד אין דוחות. דוח נשמר אוטומטית בסוף כל משחק שהפעלתם כשאתם מחוברים.</div>
              }
            </div>
          </div>
        }
      }
    </div>
  `,
})
export class TeacherPage {
  protected readonly t = inject(TeacherService);
  protected readonly tab = signal<'quizzes' | 'reports'>('quizzes');
  protected readonly quizzes = signal<MyQuiz[]>([]);
  protected readonly reports = signal<Report[]>([]);
  protected readonly open = signal<string | null>(null);
  protected readonly copied = signal<string | null>(null);
  protected readonly error = signal('');
  protected devName = '';
  private readonly gbtn = viewChild<ElementRef<HTMLElement>>('gbtn');
  protected readonly signedIn = computed(() => !!this.t.me());

  constructor() {
    effect(() => {
      if (this.signedIn()) void this.loadQuizzes();
    });
    effect(() => {
      const el = this.gbtn()?.nativeElement;
      const clientId = this.t.config()?.googleClientId;
      if (!el || !clientId) return;
      loadGoogleScript()
        .then(() => {
          window.google!.accounts.id.initialize({
            client_id: clientId,
            callback: (r) => this.t.loginWithGoogle(r.credential).catch((e: Error) => this.error.set(e.message)),
          });
          window.google!.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'he', shape: 'pill' });
        })
        .catch(() => this.error.set('לא הצלחנו לטעון את הכניסה של Google'));
    });
  }

  async devLogin() {
    try {
      await this.t.devLogin(this.devName);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async loadQuizzes() {
    try {
      this.quizzes.set(await this.t.listQuizzes());
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async loadReports() {
    try {
      this.reports.set(await this.t.listReports());
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async remove(q: MyQuiz) {
    if (!confirm(`למחוק את "${q.title}"?`)) return;
    await this.t.deleteQuiz(q.id).catch((e: Error) => this.error.set(e.message));
    await this.loadQuizzes();
  }

  async removeReport(r: Report) {
    if (!confirm('למחוק את הדוח?')) return;
    await this.t.deleteReport(r.id).catch((e: Error) => this.error.set(e.message));
    await this.loadReports();
  }

  async copyLink(q: MyQuiz) {
    const url = `${location.origin}/solo/${q.id}`;
    try {
      await navigator.clipboard.writeText(url);
      this.copied.set(q.id);
      setTimeout(() => this.copied.set(null), 2000);
    } catch {
      prompt('הקישור לתרגול לבד:', url);
    }
  }

  date(iso: string) {
    return new Date(iso).toLocaleString('he-IL', { dateStyle: 'medium', timeStyle: 'short' });
  }

  avg(r: Report) {
    const qs = r.data.questions;
    return qs.length ? Math.round(qs.reduce((s, q) => s + q.correctPct, 0) / qs.length) : 0;
  }

  csv(r: Report) {
    const esc = (v: string | number) => {
      let t = String(v);
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
      return `"${t.replace(/"/g, '""')}"`;
    };
    const lines = [
      ['מקום', 'כינוי', 'נקודות', 'תשובות נכונות', 'רצף שיא'].map(esc).join(','),
      ...r.data.players.map((p, i) => [i + 1, p.nickname, p.score, p.correctCount, p.bestStreak].map(esc).join(',')),
      '',
      ['שאלה', 'אחוז נכונות'].map(esc).join(','),
      ...r.data.questions.map((q) => [q.text, q.correctPct + '%'].map(esc).join(',')),
    ];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `report-${r.playedAt.slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
