import { DestroyRef, inject } from '@angular/core';

/**
 * Keeps the phone screen on while the page is open, so players are not dropped
 * when the screen turns off between questions. Browsers release the lock when
 * the tab is hidden, so it is requested again when the page comes back.
 */
export function keepScreenOn() {
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } };
  if (!nav.wakeLock) return;
  let lock: { release(): Promise<void> } | null = null;

  const request = () => {
    if (document.visibilityState !== 'visible') return;
    nav.wakeLock!.request('screen').then(
      (l) => (lock = l),
      () => (lock = null), // not allowed (battery saver, iframe…) — the game still works
    );
  };
  const onVisible = () => document.visibilityState === 'visible' && request();

  request();
  document.addEventListener('visibilitychange', onVisible);
  inject(DestroyRef).onDestroy(() => {
    document.removeEventListener('visibilitychange', onVisible);
    void lock?.release().catch(() => undefined);
  });
}
