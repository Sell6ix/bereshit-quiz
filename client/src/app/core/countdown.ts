import { computed, DestroyRef, inject, signal, type Signal } from '@angular/core';

/**
 * Seconds left on a server timer. `remainingMs` is what the server sent,
 * `receivedAt` is when it arrived (performance.now()).
 */
export function countdown(remainingMs: Signal<number | null | undefined>, receivedAt: Signal<number>) {
  const now = signal(performance.now());
  const id = setInterval(() => now.set(performance.now()), 200);
  inject(DestroyRef).onDestroy(() => clearInterval(id));
  return computed(() => {
    const ms = remainingMs();
    if (ms === null || ms === undefined) return null;
    // the 200 ms ticker may lag behind the moment the state arrived, so never count "negative" time
    const elapsed = Math.max(0, now() - receivedAt());
    return Math.max(0, Math.ceil((ms - elapsed) / 1000));
  });
}
