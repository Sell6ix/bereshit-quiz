import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AVATAR_LABELS, AVATARS, type AvatarKind } from '@shared/protocol';
import { SocketService } from '../core/socket.service';
import { loadSession } from '../core/session';
import { Avatar } from '../ui/avatar';

/** Player entry: game PIN + nickname, then pick an avatar, then join. */
@Component({
  selector: 'app-join',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Avatar, RouterLink],
  styles: `
    :host { display: flex; min-height: 100dvh; background: var(--night-2); justify-content: center; }
    main { width: 100%; max-width: 440px; display: flex; flex-direction: column; gap: 22px; align-items: center;
      padding: max(32px, env(safe-area-inset-top)) 20px max(28px, env(safe-area-inset-bottom)); }
    .logo { font-size: 48px; margin-top: 2vh; }
    form.card { width: 100%; padding: 22px; display: flex; flex-direction: column; gap: 12px; }
    label { font-size: 15px; font-weight: 500; color: var(--ink-2); }
    .pin { text-align: center; font-weight: 800; font-size: 28px; letter-spacing: 4px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; justify-items: center; width: 100%; }
    .pick { width: 76px; height: 76px; padding: 4px; border-radius: 50%; background: transparent; border: 3px solid transparent; display: grid; place-items: center; }
    .pick[aria-pressed="true"] { border-color: var(--gold); }
    .chosen { display: flex; flex-direction: column; align-items: center; gap: 8px; font-size: 22px; font-weight: 800; }
    .sub { color: var(--muted); font-size: 15px; text-align: center; }
    .full { width: 100%; }
    .lead { font-size: 18px; font-weight: 700; text-align: center; }
    .others { width: 100%; display: flex; flex-direction: column; gap: 10px; margin-top: 6px; }
    .other { display: flex; gap: 14px; align-items: center; text-decoration: none; color: #fff; background: rgba(255,255,255,.08);
      border: 1px solid rgba(255,255,255,.18); border-radius: 16px; padding: 14px 16px; }
    .other:hover { background: rgba(255,255,255,.14); }
    .other svg { flex: none; color: var(--gold); }
    .other b { display: block; font-size: 17px; } .other small { display: block; color: var(--muted); font-size: 14px; margin-top: 2px; }
  `,
  template: `
    <main>
      <div class="serif logo">בְּרֵאשִׁית</div>

      @if (step() === 'form') {
        <div class="lead">תלמידים: הכניסו את הקוד שמופיע על המסך של המורה</div>
        <form class="card" (ngSubmit)="toAvatar()">
          <label for="pin">קוד משחק</label>
          <input id="pin" class="field pin" name="pin" inputmode="numeric" autocomplete="off" maxlength="7"
                 [ngModel]="pinValue()" (ngModelChange)="pinValue.set($event)" required>
          <label for="nick">כינוי</label>
          <input id="nick" class="field" name="nick" maxlength="16" autocomplete="nickname" placeholder="איך יקראו לך?"
                 [ngModel]="nick()" (ngModelChange)="nick.set($event)">
          @if (error()) { <div class="error" role="alert" style="color: var(--red)">{{ error() }}</div> }
          <button class="btn btn-dark" type="submit">המשך</button>
        </form>
        <div class="others">
          <a class="other" routerLink="/host">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>
            <span><b>אני מורה — פתיחת משחק לכיתה</b><small>פותחים במחשב שמחובר למקרן. התלמידים נכנסים מהטלפון עם הקוד שיופיע.</small></span>
          </a>
          <a class="other" routerLink="/solo/bereshit">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>
            <span><b>לשחק לבד</b><small>תרגול בלי מורה ובלי קוד, בקצב שלך — על מכשיר אחד.</small></span>
          </a>
        </div>
      } @else {
        <h1 class="serif" style="margin: 0; font-size: 30px">בחרו דמות</h1>
        <div class="sub">כל דמות היא משהו שנברא בששת הימים</div>
        <div class="chosen"><app-avatar [kind]="avatar()" [size]="120" />{{ nick() || 'שחקן' }} · {{ labels[avatar()] }}</div>
        <div class="grid" role="group" aria-label="דמויות">
          @for (a of avatars; track a) {
            <button type="button" class="pick" [attr.aria-pressed]="a === avatar()" [attr.aria-label]="labels[a]" (click)="avatar.set(a)">
              <app-avatar [kind]="a" [size]="62" />
            </button>
          }
        </div>
        @if (error()) { <div class="error" role="alert">{{ error() }}</div> }
        <button class="btn btn-gold full" (click)="join()" [disabled]="busy()">זה אני!</button>
        <button class="btn btn-ghost full" (click)="step.set('form')">חזרה</button>
      }
    </main>
  `,
})
export class JoinPage implements OnInit {
  /** ?pin=123456 from the QR code */
  readonly pin = input<string>();
  private readonly socket = inject(SocketService);
  private readonly router = inject(Router);

  protected readonly avatars = AVATARS;
  protected readonly labels = AVATAR_LABELS;
  protected readonly step = signal<'form' | 'avatar'>('form');
  protected readonly pinValue = signal('');
  protected readonly nick = signal('');
  protected readonly avatar = signal<AvatarKind>(AVATARS[Math.floor(Math.random() * AVATARS.length)]);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  private readonly cleanPin = computed(() => this.pinValue().replace(/\D/g, ''));

  ngOnInit() {
    if (this.pin()) this.pinValue.set(this.pin()!);
    // already in a game in this browser → go back to it
    if (loadSession()?.kind === 'player') void this.router.navigate(['/play']);
  }

  toAvatar() {
    this.error.set('');
    if (this.cleanPin().length !== 6) return this.error.set('קוד המשחק הוא 6 ספרות');
    if (!this.nick().trim()) return this.error.set('צריך לבחור כינוי');
    this.step.set('avatar');
  }

  async join() {
    this.busy.set(true);
    this.error.set('');
    const res = await this.socket.call<{ playerId: string; token: string }>('player:join', {
      pin: this.cleanPin(), nickname: this.nick(), avatar: this.avatar(),
    });
    this.busy.set(false);
    if (!res.ok) {
      this.error.set(res.error);
      if (res.error.includes('כינוי')) this.step.set('form');
      return;
    }
    await this.socket.startSession({ kind: 'player', pin: this.cleanPin(), playerId: res.playerId, token: res.token });
    await this.router.navigate(['/play']);
  }
}
