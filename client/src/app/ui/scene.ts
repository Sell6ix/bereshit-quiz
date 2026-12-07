import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal } from '@angular/core';

/**
 * The background that grows with the days of creation.
 * stage 0 = darkness over the water, 1 light, 2 sky & sea, 3 land & plants,
 * 4 sun, moon & stars, 5 fish & birds, 6 animals & people, 7 Shabbat glow,
 * 8 Gan Eden (chapter 2): a river parting into four heads, the Tree of Life and the Tree of Knowledge.
 */
@Component({
  selector: 'app-scene',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  styles: `
    :host { position: absolute; inset: 0; overflow: hidden; background: #06070f; pointer-events: none; }
    .layer, svg { position: absolute; inset: 0; width: 100%; height: 100%; }
    /* animate only changes after the first paint, so a page never opens with every layer fading out */
    .all { position: absolute; inset: 0; }
    .all.ready .layer, .all.ready svg { transition: opacity 1.6s ease; }
    .light { background: radial-gradient(ellipse 70% 60% at 50% 0%, rgba(255,236,190,.55), rgba(255,236,190,0) 70%); }
    .sky { position: absolute; left: 0; right: 0; top: 0; height: 58%; background: linear-gradient(#1f4d8c, #78b2e0); }
    .sea { position: absolute; left: 0; right: 0; top: 58%; bottom: 0; background: linear-gradient(#1d6a86, #0b2c42); }
    .shabbat { background: radial-gradient(ellipse 80% 70% at 50% 10%, rgba(255,200,120,.38), rgba(255,200,120,0) 75%); }
  `,
  template: `
    <div class="all" [class.ready]="ready()">
    <div class="layer light" [style.opacity]="on(1)"></div>
    <div class="layer" [style.opacity]="on(2)"><div class="sky"></div><div class="sea"></div></div>

    <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" [style.opacity]="stage() < 2 ? 1 : 0">
      <g fill="none" stroke="rgba(150,170,230,.22)" stroke-width="2">
        <path d="M0 470 Q160 450 320 470 T640 470 T960 470 T1280 470"/>
        <path d="M0 530 Q160 510 320 530 T640 530 T960 530 T1280 530"/>
        <path d="M0 600 Q160 580 320 600 T640 600 T960 600 T1280 600"/>
        <path d="M0 670 Q160 650 320 670 T640 670 T960 670 T1280 670"/>
      </g>
    </svg>

    <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" [style.opacity]="on(4)">
      <circle cx="1090" cy="130" r="92" fill="rgba(255,213,106,.25)"/>
      <circle cx="1090" cy="130" r="56" fill="#ffd56a"/>
      <path d="M190 70 A40 40 0 1 0 236 132 A32 32 0 1 1 190 70 Z" fill="#f3f0e0"/>
      <g fill="#fff">
        <circle cx="320" cy="60" r="2.5"/><circle cx="400" cy="120" r="2"/><circle cx="470" cy="50" r="3"/>
        <circle cx="560" cy="95" r="2"/><circle cx="640" cy="40" r="2.5"/><circle cx="720" cy="110" r="2"/>
        <circle cx="800" cy="60" r="3"/><circle cx="880" cy="140" r="2"/><circle cx="120" cy="170" r="2"/>
        <circle cx="80" cy="60" r="2.5"/><circle cx="950" cy="40" r="2"/><circle cx="260" cy="190" r="2"/>
      </g>
    </svg>

    <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" [style.opacity]="on(3)">
      <path d="M520 720 C600 560 760 520 900 540 C1040 560 1160 500 1280 470 L1280 720 Z" fill="#4a8a3f"/>
      <path d="M640 720 C760 625 900 605 1040 622 C1140 634 1220 602 1280 592 L1280 720 Z" fill="#35702f"/>
      <rect x="755" y="500" width="10" height="44" fill="#5a3d22"/><circle cx="760" cy="492" r="30" fill="#2a5f2a"/>
      <rect x="975" y="494" width="10" height="46" fill="#5a3d22"/><circle cx="980" cy="484" r="34" fill="#2a5f2a"/>
      <rect x="1175" y="456" width="10" height="44" fill="#5a3d22"/><circle cx="1180" cy="446" r="30" fill="#2a5f2a"/>
      <circle cx="968" cy="478" r="5" fill="#d8443a"/><circle cx="992" cy="492" r="5" fill="#d8443a"/>
    </svg>

    <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" [style.opacity]="on(5)">
      <g fill="none" stroke="#1b2333" stroke-width="3" stroke-linecap="round">
        <path d="M400 190 q10 -10 20 0 q10 -10 20 0"/><path d="M470 160 q8 -8 16 0 q8 -8 16 0"/>
        <path d="M540 210 q10 -10 20 0 q10 -10 20 0"/><path d="M840 230 q8 -8 16 0 q8 -8 16 0"/>
      </g>
      <ellipse cx="120" cy="520" rx="24" ry="10" fill="#f2a541"/><polygon points="96,520 80,510 80,530" fill="#f2a541"/>
      <ellipse cx="300" cy="580" rx="20" ry="9" fill="#e86f5a"/><polygon points="320,580 336,571 336,589" fill="#e86f5a"/>
      <ellipse cx="190" cy="650" rx="26" ry="11" fill="#9fd3e8"/><polygon points="164,650 146,639 146,661" fill="#9fd3e8"/>
      <ellipse cx="420" cy="660" rx="18" ry="8" fill="#f2a541"/><polygon points="438,660 452,652 452,668" fill="#f2a541"/>
    </svg>

    <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" [style.opacity]="on(6)">
      <g fill="#6b4a2b">
        <ellipse cx="860" cy="610" rx="34" ry="16"/><circle cx="896" cy="596" r="11"/>
        <rect x="834" y="618" width="6" height="24"/><rect x="848" y="620" width="6" height="22"/><rect x="868" y="620" width="6" height="22"/><rect x="882" y="618" width="6" height="24"/>
        <ellipse cx="1150" cy="562" rx="30" ry="14"/><circle cx="1118" cy="550" r="10"/>
        <rect x="1128" y="568" width="6" height="22"/><rect x="1142" y="570" width="6" height="20"/><rect x="1158" y="570" width="6" height="20"/><rect x="1170" y="568" width="6" height="22"/>
      </g>
      <g fill="#2b1d14">
        <circle cx="1030" cy="578" r="9"/><path d="M1020 590 h20 l4 40 h-28 Z"/>
        <circle cx="1062" cy="582" r="8"/><path d="M1053 593 h18 l5 37 h-28 Z"/>
      </g>
    </svg>

    <div class="layer shabbat" [style.opacity]="on(7)"></div>

    <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" [style.opacity]="on(8)">
      <!-- the river goes out of Eden and parts into four heads -->
      <g fill="none" stroke="#5fb4e0" stroke-linecap="round">
        <path d="M905 548 C900 590 930 610 920 640" stroke-width="16"/>
        <path d="M920 640 C880 670 800 690 760 720" stroke-width="9"/>
        <path d="M920 640 C900 680 880 700 870 720" stroke-width="9"/>
        <path d="M920 640 C950 680 980 700 990 720" stroke-width="9"/>
        <path d="M920 640 C990 665 1080 690 1120 720" stroke-width="9"/>
      </g>
      <circle cx="905" cy="548" r="14" fill="#8fd3f4"/>
      <!-- Tree of Life: golden fruit and a soft glow -->
      <circle cx="680" cy="560" r="78" fill="rgba(255,220,120,.25)"/>
      <rect x="672" y="575" width="16" height="50" rx="4" fill="#6b4423"/>
      <circle cx="680" cy="555" r="48" fill="#2f7d32"/>
      <g fill="#ffd56a"><circle cx="660" cy="540" r="6"/><circle cx="700" cy="530" r="6"/><circle cx="684" cy="570" r="6"/><circle cx="650" cy="568" r="5"/><circle cx="712" cy="560" r="5"/></g>
      <!-- Tree of Knowledge of good and bad: dark red fruit -->
      <rect x="1226" y="470" width="14" height="44" rx="4" fill="#6b4423"/>
      <circle cx="1233" cy="452" r="40" fill="#24602a"/>
      <g fill="#b3262f"><circle cx="1218" cy="440" r="6"/><circle cx="1250" cy="450" r="6"/><circle cx="1228" cy="468" r="6"/></g>
      <!-- flowers -->
      <g><circle cx="600" cy="690" r="5" fill="#f06a9b"/><circle cx="830" cy="650" r="5" fill="#ffd56a"/><circle cx="1050" cy="690" r="5" fill="#f06a9b"/>
        <circle cx="1180" cy="640" r="5" fill="#fff"/><circle cx="760" cy="660" r="4" fill="#fff"/><circle cx="1110" cy="610" r="4" fill="#ffd56a"/></g>
    </svg>
    </div>
  `,
})
export class Scene {
  readonly stage = input(0);
  protected readonly ready = signal(false);

  constructor() {
    const t = setTimeout(() => this.ready.set(true), 150);
    inject(DestroyRef).onDestroy(() => clearTimeout(t));
  }

  protected on(n: number) {
    return this.stage() >= n ? 1 : 0;
  }
}

export const DAY_LETTERS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ז׳'];

/** Name of each background stage, shown on the "creation" screen (questions may be in any order). */
export const STAGE_NAMES = ['', 'יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'יום שביעי', 'גן עדן'];

/** The seven day chips at the top; filled ones are already built into the background. */
@Component({
  selector: 'app-day-chips',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: flex; gap: 6px; align-items: center; background: rgba(6,7,15,.55); padding: 6px 10px; border-radius: 999px; }
    .d { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; font-size: 14px;
      background: rgba(255,255,255,.12); color: #c9cfe6; transition: background .6s; }
    .d.done { background: #ffd56a; color: #2a1d00; }
    .d.eden { width: auto; padding: 0 10px; border-radius: 999px; white-space: nowrap; }
    @media (max-width: 400px) { :host { gap: 4px; padding: 5px 8px; } .d { width: 28px; height: 28px; font-size: 13px; } }
  `,
  template: `@for (d of days; track $index) { <span class="d" [class.done]="$index < stage()">{{ d }}</span> }
    @if (stage() >= 8) { <span class="d done eden">גן עדן</span> }
    <span class="sr-only">{{ label() }}</span>`,
})
export class DayChips {
  readonly stage = input(0);
  protected readonly days = DAY_LETTERS;
  protected readonly label = computed(() => `נבראו ${Math.min(this.stage(), 7)} מתוך 7 ימים` + (this.stage() >= 8 ? ', וגן עדן' : ''));
}
