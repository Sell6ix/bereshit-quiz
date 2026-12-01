import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import type { Quiz, QuizQuestion } from '@shared/protocol';
import { TeacherService, type QuizDraft } from '../core/teacher.service';
import { ANSWER_COLORS, Shape } from '../ui/shape';

/** What the form edits: always 4 answer slots, empty ones are dropped on save. */
interface EditQuestion {
  type: 'choice' | 'order';
  tag: string;
  text: string;
  answers: string[];
  correct: number;
  timeLimit: number;
  points: 0 | 1 | 2;
  revealStage: number; // 0 = no change to the background
  verse: string;
  label: string;
}

const STAGES = [
  { v: 0, t: 'בלי שינוי ברקע' },
  { v: 1, t: 'יום א׳ · אור' }, { v: 2, t: 'יום ב׳ · רקיע ומים' }, { v: 3, t: 'יום ג׳ · יבשה וצמחים' },
  { v: 4, t: 'יום ד׳ · מאורות' }, { v: 5, t: 'יום ה׳ · דגים ועופות' }, { v: 6, t: 'יום ו׳ · חיות ואדם' },
  { v: 7, t: 'יום ז׳ · שבת' }, { v: 8, t: 'פרק ב׳ · גן עדן' },
];

function blank(): EditQuestion {
  return { type: 'choice', tag: '', text: '', answers: ['', '', '', ''], correct: 0, timeLimit: 20, points: 1, revealStage: 0, verse: '', label: '' };
}

function fromQuiz(q: QuizQuestion): EditQuestion {
  const answers = [...q.answers, '', '', '', ''].slice(0, 4);
  return {
    type: q.type ?? 'choice', tag: q.tag ?? '', text: q.text, answers, correct: q.correct ?? 0,
    timeLimit: q.timeLimit ?? 20, points: q.points ?? 1,
    revealStage: q.reveal?.stage ?? 0, verse: q.reveal?.verse ?? '', label: q.reveal?.label ?? '',
  };
}

/** Returns the question for the API, or an error message in Hebrew. */
function toQuiz(e: EditQuestion, n: number): QuizQuestion | string {
  const where = `שאלה ${n}: `;
  if (!e.text.trim()) return where + 'חסר נוסח השאלה';
  const filled = e.answers.map((a, i) => ({ a: a.trim(), i })).filter((x) => x.a);
  if (filled.length < 2) return where + 'צריך לפחות שתי תשובות';
  if (e.type === 'choice' && !e.answers[e.correct]?.trim()) return where + 'סמנו תשובה נכונה שאינה ריקה';
  if (e.revealStage && (!e.verse.trim() || !e.label.trim())) return where + 'לחשיפה ברקע צריך פסוק ומה נוסף';
  const q: QuizQuestion = {
    text: e.text.trim(),
    answers: filled.map((x) => x.a),
    timeLimit: e.timeLimit,
    points: e.points,
  };
  if (e.type === 'order') q.type = 'order';
  else q.correct = filled.findIndex((x) => x.i === e.correct);
  if (e.tag.trim()) q.tag = e.tag.trim();
  if (e.revealStage) q.reveal = { stage: e.revealStage, verse: e.verse.trim(), label: e.label.trim() };
  return q;
}

@Component({
  selector: 'app-editor',
  imports: [FormsModule, RouterLink, Shape],
  styles: `
    :host { display: block; min-height: 100dvh; background: var(--paper); color: var(--ink); }
    header { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; align-items: center;
      padding: 12px 20px; background: #fff; border-bottom: 1px solid var(--line); }
    header a { color: var(--ink-2); }
    .wrap { max-width: 900px; margin: 0 auto; padding: 20px 16px 80px; display: flex; flex-direction: column; gap: 16px; }
    .box { background: #fff; border: 1px solid var(--line); border-radius: 18px; padding: 18px; display: flex; flex-direction: column; gap: 12px; }
    label { font-size: 13px; font-weight: 700; color: var(--ink-2); }
    input, select { height: 44px; border: 2px solid var(--line); border-radius: 10px; padding: 0 10px; font-size: 16px; color: var(--ink); background: #fff; width: 100%; }
    .qtext { font-size: 20px; font-weight: 700; height: 52px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
    .answers { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; }
    .ans { display: flex; align-items: center; gap: 8px; border: 2px solid var(--line); border-radius: 12px; padding: 6px 8px; }
    .ans.right { border-color: var(--green); background: #eef7ef; }
    .ans input { border: none; height: 38px; padding: 0 4px; }
    .chip { flex: none; width: 34px; height: 34px; border-radius: 8px; display: grid; place-items: center; }
    .num { flex: none; width: 28px; height: 28px; border-radius: 50%; background: #ece8dd; display: grid; place-items: center; font-weight: 800; font-size: 14px; }
    .right-btn { flex: none; width: 34px; height: 34px; border-radius: 50%; border: 2px solid #c9c6bd; background: #fff; padding: 0; display: grid; place-items: center; }
    .right-btn[aria-pressed="true"] { background: var(--green); border-color: var(--green); }
    .qhead { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
    .qhead b { font-size: 18px; }
    .tools { display: flex; gap: 6px; flex-wrap: wrap; }
    .sm { border: 2px solid var(--ink); background: #fff; color: var(--ink); border-radius: 10px; padding: 6px 12px; font-weight: 700; font-size: 14px; }
    .sm.danger { border-color: var(--red); color: var(--red); }
    .hint { font-size: 13px; color: var(--ink-2); }
    .err { position: sticky; bottom: 12px; background: var(--red); color: #fff; border-radius: 12px; padding: 12px 16px; font-weight: 700; }
    .ok { color: var(--green); font-weight: 700; }
  `,
  template: `
    <header>
      <a routerLink="/teacher">→ החידונים שלי</a>
      <div style="display: flex; gap: 10px; align-items: center">
        @if (saved()) { <span class="ok" role="status">נשמר</span> }
        <button class="btn btn-dark" style="min-height: 44px; padding: 8px 22px; font-size: 17px" (click)="save()" [disabled]="busy() || !loaded()">שמירה</button>
      </div>
    </header>
    <div class="wrap">
      @if (!loaded()) {
        <div class="hint">טוענים…</div>
      } @else {
        <div class="box">
          <label for="title">שם החידון</label>
          <input id="title" [(ngModel)]="title" maxlength="80" placeholder="למשל: פרשת נח">
          <label for="subtitle">תיאור קצר (לא חובה)</label>
          <input id="subtitle" [(ngModel)]="subtitle" maxlength="120" placeholder="למשל: פרקים ו׳–ט׳">
        </div>

        @for (q of questions; track q; let i = $index) {
          <div class="box">
            <div class="qhead">
              <b>שאלה {{ i + 1 }}</b>
              <div class="tools">
                <button class="sm" (click)="move(i, -1)" [disabled]="i === 0" aria-label="העברה למעלה">↑</button>
                <button class="sm" (click)="move(i, 1)" [disabled]="i === questions.length - 1" aria-label="העברה למטה">↓</button>
                <button class="sm" (click)="duplicate(i)">שכפול</button>
                <button class="sm danger" (click)="removeQ(i)" [disabled]="questions.length === 1">מחיקה</button>
              </div>
            </div>
            <div class="grid">
              <div><label [for]="'type' + i">סוג</label>
                <select [id]="'type' + i" [(ngModel)]="q.type"><option value="choice">בחירת תשובה</option><option value="order">לסדר לפי הסדר</option></select></div>
              <div><label [for]="'tag' + i">תווית (לא חובה)</label><input [id]="'tag' + i" [(ngModel)]="q.tag" maxlength="40" placeholder="יום ראשון"></div>
              <div><label [for]="'time' + i">זמן</label>
                <select [id]="'time' + i" [(ngModel)]="q.timeLimit">@for (s of times; track s) { <option [ngValue]="s">{{ s }} שניות</option> }</select></div>
              <div><label [for]="'pts' + i">ניקוד</label>
                <select [id]="'pts' + i" [(ngModel)]="q.points"><option [ngValue]="1">רגיל</option><option [ngValue]="2">כפול</option><option [ngValue]="0">בלי ניקוד</option></select></div>
            </div>
            <label [for]="'text' + i">השאלה</label>
            <input class="qtext" [id]="'text' + i" [(ngModel)]="q.text" maxlength="200" placeholder="מה נברא ביום הראשון?">
            @if (q.type === 'order') {
              <div class="hint">כתבו את הפריטים בסדר הנכון. השחקנים יראו אותם מעורבבים.</div>
            } @else {
              <div class="hint">סמנו את התשובה הנכונה בעיגול שבצד. אפשר להשאיר שדות ריקים (לפחות 2 תשובות).</div>
            }
            <div class="answers">
              @for (a of q.answers; track $index; let j = $index) {
                <div class="ans" [class.right]="q.type === 'choice' && q.correct === j">
                  @if (q.type === 'order') { <span class="num">{{ j + 1 }}</span> }
                  <span class="chip" [style.background]="colors[j]"><app-shape [index]="j" [size]="16" /></span>
                  <input [(ngModel)]="q.answers[j]" maxlength="80" [attr.aria-label]="'תשובה ' + (j + 1)" [placeholder]="'תשובה ' + (j + 1)">
                  @if (q.type === 'choice') {
                    <button class="right-btn" [attr.aria-pressed]="q.correct === j" (click)="q.correct = j" aria-label="זו התשובה הנכונה">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>
                    </button>
                  }
                </div>
              }
            </div>
            <div class="grid">
              <div><label [for]="'stage' + i">אחרי השאלה, נחשף ברקע</label>
                <select [id]="'stage' + i" [(ngModel)]="q.revealStage">@for (s of stages; track s.v) { <option [ngValue]="s.v">{{ s.t }}</option> }</select></div>
              @if (q.revealStage) {
                <div><label [for]="'verse' + i">פסוק למסך החשיפה</label><input [id]="'verse' + i" [(ngModel)]="q.verse" maxlength="120" style="font-family: var(--serif)"></div>
                <div><label [for]="'label' + i">מה נוסף</label><input [id]="'label' + i" [(ngModel)]="q.label" maxlength="60" placeholder="אור"></div>
              }
            </div>
          </div>
        }
        <button class="btn btn-white" style="border: 2px dashed #b9b5aa" (click)="add()">+ הוספת שאלה</button>
      }
      @if (error()) { <div class="err" role="alert">{{ error() }}</div> }
    </div>
  `,
})
export class EditorPage implements OnInit {
  readonly id = input.required<string>();
  /** ?from=bereshit — start from a copy of a built-in quiz */
  readonly from = input<string>();
  private readonly t = inject(TeacherService);
  private readonly router = inject(Router);
  protected readonly colors = ANSWER_COLORS;
  protected readonly stages = STAGES;
  protected readonly times = [10, 20, 30, 45, 60, 90];
  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal('');
  protected title = '';
  protected subtitle = '';
  protected questions: EditQuestion[] = [blank()];

  async ngOnInit() {
    try {
      let quiz: Quiz | null = null;
      if (this.id() !== 'new') quiz = await this.t.getQuiz(this.id());
      else if (this.from()) {
        const res = await fetch(`/api/quizzes/${encodeURIComponent(this.from()!)}/play`);
        if (res.ok) quiz = await res.json();
        if (quiz) quiz.title = `${quiz.title} (עותק)`;
      }
      if (quiz) {
        this.title = quiz.title;
        this.subtitle = quiz.subtitle ?? '';
        this.questions = quiz.questions.map(fromQuiz);
      }
    } catch (e) {
      this.error.set((e as Error).message);
    }
    this.loaded.set(true);
  }

  add() {
    this.questions.push(blank());
  }

  duplicate(i: number) {
    this.questions.splice(i + 1, 0, structuredClone(this.questions[i]));
  }

  removeQ(i: number) {
    if (confirm(`למחוק את שאלה ${i + 1}?`)) this.questions.splice(i, 1);
  }

  move(i: number, d: number) {
    const [q] = this.questions.splice(i, 1);
    this.questions.splice(i + d, 0, q);
  }

  async save() {
    this.error.set('');
    this.saved.set(false);
    if (!this.title.trim()) return this.error.set('חסר שם לחידון');
    const out: QuizQuestion[] = [];
    for (const [i, q] of this.questions.entries()) {
      const r = toQuiz(q, i + 1);
      if (typeof r === 'string') return this.error.set(r);
      out.push(r);
    }
    const draft: QuizDraft = { title: this.title.trim(), questions: out };
    if (this.subtitle.trim()) draft.subtitle = this.subtitle.trim();
    this.busy.set(true);
    try {
      if (this.id() === 'new') {
        const { id } = await this.t.createQuiz(draft);
        await this.router.navigate(['/teacher/quiz', id], { replaceUrl: true });
      } else {
        await this.t.updateQuiz(this.id(), draft);
      }
      this.saved.set(true);
      setTimeout(() => this.saved.set(false), 2500);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
