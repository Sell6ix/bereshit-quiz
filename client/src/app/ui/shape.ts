import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export const ANSWER_COLORS = ['#C2303B', '#1D5DB5', '#8F6000', '#2B7A3B'];
const CLIPS = [
  'polygon(50% 4%, 100% 96%, 0 96%)',
  'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)',
  'circle(50% at 50% 50%)',
  'inset(8% 8% 8% 8%)',
];
export const SHAPE_NAMES = ['משולש', 'מעוין', 'עיגול', 'ריבוע'];

/** White answer shape (triangle, diamond, circle, square) — answers are told apart by shape, not only by colour. */
@Component({
  selector: 'app-shape',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.clip-path]': 'clip()',
  },
  styles: `:host { display: inline-block; flex: none; background: #fff; }`,
  template: '',
})
export class Shape {
  readonly index = input.required<number>();
  readonly size = input(40);
  protected readonly clip = computed(() => CLIPS[this.index() % 4]);
}
