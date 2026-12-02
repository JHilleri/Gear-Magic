// Touch screens: which kind of pointer the player is using right now, and the page-level guards a
// full-screen game needs there (the browser must not zoom the HUD while the map handles pinches).

let touch = false;
let installed = false;

/** True while the last press came from a finger or a pen (a mouse press switches back). */
export function isTouchInput(): boolean { return touch; }

/** Test hook / manual override. */
export function setTouchInput(on: boolean): void {
  touch = on;
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('touch-input', on);
}

/** "Tap" on a touch screen, "Click" with a mouse (HUD wording). */
export function tapWord(capital = true): string {
  return touch ? (capital ? 'Tap' : 'tap') : (capital ? 'Click' : 'click');
}

/**
 * Track the pointer kind and stop the browser's own zoom gestures (pinch and double tap on the
 * HUD; iOS Safari ignores `user-scalable=no`, so its gesture events are cancelled too). Idempotent.
 */
export function installTouchTracking(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  // A phone or tablet before its first touch (the first press settles it either way).
  try { if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) setTouchInput(true); } catch { /* ignore */ }
  window.addEventListener('pointerdown', (e) => {
    const t = e.pointerType === 'touch' || e.pointerType === 'pen';
    if (t !== touch) setTouchInput(t);
  }, { capture: true, passive: true });
  const stop = (e: Event) => e.preventDefault();
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, stop, { passive: false });
  // Two fingers on a panel would pinch-zoom the page where `touch-action` is not honoured.
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
}
