import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AVATAR_LABELS, type AvatarKind } from '@shared/protocol';

const BG: Record<AvatarKind, string> = {
  sun: '#FFF1C2', moon: '#23305E', star: '#3B2F73', fish: '#CDEEF7', bird: '#DCEBFF', whale: '#D6E6FB',
  tree: '#DDF0D0', flower: '#FDE3EC', lion: '#FBE6CC', sheep: '#9FD18B', owl: '#E9DDF5', turtle: '#CDEBF5',
};

/** Round player badge: one creature or thing from the six days of creation. */
@Component({
  selector: 'app-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.width.px]': 'size()', '[style.height.px]': 'size()', '[style.background]': 'bg()' },
  styles: `:host { display: inline-block; flex: none; border-radius: 50%; overflow: hidden; box-shadow: inset 0 0 0 3px rgba(255,255,255,.55); } svg { display: block; }`,
  template: `
<svg viewBox="0 0 64 64" width="100%" height="100%" role="img" [attr.aria-label]="label()">
  @switch (kind()) {
    @case ('sun') {
      <g stroke="#E8901A" stroke-width="4" stroke-linecap="round"><path d="M32 6v7M32 51v7M6 32h7M51 32h7M13.6 13.6l5 5M45.4 45.4l5 5M13.6 50.4l5-5M45.4 18.6l5-5"/></g>
      <circle cx="32" cy="32" r="15" fill="#FFC23A"/>
      <circle cx="27" cy="30" r="2.2" fill="#3a2600"/><circle cx="37" cy="30" r="2.2" fill="#3a2600"/>
      <path d="M27 36q5 5 10 0" fill="none" stroke="#3a2600" stroke-width="2.2" stroke-linecap="round"/>
    }
    @case ('moon') {
      <circle cx="14" cy="16" r="1.6" fill="#FFE9A8"/><circle cx="50" cy="12" r="1.3" fill="#FFE9A8"/><circle cx="52" cy="48" r="1.6" fill="#FFE9A8"/>
      <path d="M36 12a20 20 0 1 0 16 30a16 16 0 1 1 -16 -30z" fill="#F3EBC8"/>
      <circle cx="25" cy="34" r="2.2" fill="#23305E"/>
      <path d="M22 41q4 3 8 0" fill="none" stroke="#23305E" stroke-width="2" stroke-linecap="round"/>
    }
    @case ('star') {
      <polygon points="32,8 39,24 56,25 43,36 47,53 32,44 17,53 21,36 8,25 25,24" fill="#FFD56A" stroke="#E8A21A" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="28" cy="32" r="2.2" fill="#3B2F73"/><circle cx="36" cy="32" r="2.2" fill="#3B2F73"/>
      <path d="M29 38q3 2.5 6 0" fill="none" stroke="#3B2F73" stroke-width="2" stroke-linecap="round"/>
    }
    @case ('fish') {
      <path d="M10 46q6 4 12 0M40 52q6 4 12 0" fill="none" stroke="#7FC4DA" stroke-width="2" stroke-linecap="round"/>
      <polygon points="12,32 2,22 2,42" fill="#E8842F"/>
      <ellipse cx="32" cy="32" rx="20" ry="13" fill="#F2A541"/>
      <path d="M28 20q4 -8 10 -2" fill="#E8842F"/>
      <path d="M24 22v20M30 20v24" stroke="#E8842F" stroke-width="2"/>
      <circle cx="42" cy="29" r="4" fill="#fff"/><circle cx="43" cy="29" r="2" fill="#14161f"/>
    }
    @case ('bird') {
      <circle cx="32" cy="34" r="17" fill="#E8574A"/>
      <ellipse cx="27" cy="38" rx="10" ry="7" fill="#B83A30" transform="rotate(-20 27 38)"/>
      <polygon points="48,30 58,33 48,36" fill="#FFB547"/>
      <circle cx="40" cy="28" r="2.4" fill="#14161f"/>
      <path d="M28 17q2 -7 7 -6" fill="none" stroke="#B83A30" stroke-width="3" stroke-linecap="round"/>
    }
    @case ('whale') {
      <path d="M32 18v-8M32 14l-5 -5M32 14l5 -5" fill="none" stroke="#7FB0E8" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M8 36q0 -16 24 -16q22 0 22 16q0 10 -10 12h-26q-10 0 -10 -12z" fill="#3F6FB5"/>
      <path d="M54 40l8 -8v14z" fill="#3F6FB5"/>
      <path d="M14 40q14 8 32 0" fill="none" stroke="#A9C6EE" stroke-width="2.5"/>
      <circle cx="22" cy="32" r="2.4" fill="#fff"/>
    }
    @case ('tree') {
      <rect x="28" y="38" width="8" height="20" rx="2" fill="#7A5230"/>
      <circle cx="32" cy="28" r="18" fill="#3E8E41"/>
      <circle cx="21" cy="22" r="3" fill="#E8574A"/><circle cx="44" cy="34" r="3" fill="#E8574A"/><circle cx="40" cy="16" r="3" fill="#E8574A"/>
      <circle cx="28" cy="29" r="2.2" fill="#123a14"/><circle cx="36" cy="29" r="2.2" fill="#123a14"/>
      <path d="M29 34q3 2.5 6 0" fill="none" stroke="#123a14" stroke-width="2" stroke-linecap="round"/>
    }
    @case ('flower') {
      <path d="M32 44v16" stroke="#3E8E41" stroke-width="3"/>
      <g fill="#F06A9B"><circle cx="32" cy="17" r="9"/><circle cx="46" cy="27" r="9"/><circle cx="41" cy="43" r="9"/><circle cx="23" cy="43" r="9"/><circle cx="18" cy="27" r="9"/></g>
      <circle cx="32" cy="31" r="10" fill="#FFD56A"/>
      <circle cx="28.5" cy="30" r="1.8" fill="#5a3a00"/><circle cx="35.5" cy="30" r="1.8" fill="#5a3a00"/>
      <path d="M29.5 34q2.5 2 5 0" fill="none" stroke="#5a3a00" stroke-width="1.6" stroke-linecap="round"/>
    }
    @case ('lion') {
      <circle cx="32" cy="32" r="22" fill="#C8742B"/>
      <circle cx="32" cy="34" r="14" fill="#F2B35B"/>
      <circle cx="21" cy="21" r="4" fill="#F2B35B"/><circle cx="43" cy="21" r="4" fill="#F2B35B"/>
      <circle cx="27" cy="31" r="2.2" fill="#3a2000"/><circle cx="37" cy="31" r="2.2" fill="#3a2000"/>
      <path d="M29 37h6l-3 3z" fill="#7a3f10"/>
      <path d="M32 40v3M28 44q4 2 8 0" fill="none" stroke="#7a3f10" stroke-width="1.8" stroke-linecap="round"/>
    }
    @case ('sheep') {
      <g fill="#fff"><circle cx="20" cy="26" r="9"/><circle cx="32" cy="20" r="10"/><circle cx="44" cy="26" r="9"/><circle cx="18" cy="38" r="9"/><circle cx="46" cy="38" r="9"/><circle cx="32" cy="44" r="12"/></g>
      <ellipse cx="32" cy="35" rx="9" ry="11" fill="#3A3A44"/>
      <ellipse cx="22" cy="31" rx="5" ry="2.5" fill="#3A3A44" transform="rotate(-25 22 31)"/><ellipse cx="42" cy="31" rx="5" ry="2.5" fill="#3A3A44" transform="rotate(25 42 31)"/>
      <circle cx="28.5" cy="33" r="2" fill="#fff"/><circle cx="35.5" cy="33" r="2" fill="#fff"/>
    }
    @case ('owl') {
      <path d="M16 22l4 -10l6 7M48 22l-4 -10l-6 7" fill="#8A5A3C"/>
      <ellipse cx="32" cy="36" rx="18" ry="20" fill="#8A5A3C"/>
      <ellipse cx="32" cy="44" rx="10" ry="10" fill="#C9A27E"/>
      <circle cx="25" cy="30" r="7" fill="#fff"/><circle cx="39" cy="30" r="7" fill="#fff"/>
      <circle cx="26" cy="30" r="3.2" fill="#14161f"/><circle cx="38" cy="30" r="3.2" fill="#14161f"/>
      <polygon points="29,36 35,36 32,41" fill="#FFB547"/>
    }
    @case ('turtle') {
      <ellipse cx="16" cy="46" rx="5" ry="3" fill="#8CC08A"/><ellipse cx="42" cy="46" rx="5" ry="3" fill="#8CC08A"/>
      <circle cx="50" cy="36" r="8" fill="#8CC08A"/>
      <path d="M8 44a21 21 0 0 1 42 0z" fill="#3D7A4E"/>
      <path d="M22 44l3 -10h8l3 10M18 36l7 -2M40 36l-7 -2" fill="none" stroke="#2A5A37" stroke-width="2"/>
      <circle cx="52" cy="34" r="2" fill="#14161f"/>
    }
  }
</svg>`,
})
export class Avatar {
  readonly kind = input.required<AvatarKind>();
  readonly size = input(48);
  protected readonly bg = computed(() => BG[this.kind()] ?? BG.sun);
  protected readonly label = computed(() => AVATAR_LABELS[this.kind()] ?? '');
}
