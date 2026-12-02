// Global hover tooltip: any element spreads `{...tip(content)}`; one floating layer renders it,
// positioned next to the anchor and clamped to the viewport.
// Touch screens have no hover: a tap on a label, a stat or a disabled button shows its tooltip,
// holding a finger on a working button shows it without pressing the button, and the next touch
// anywhere puts it away.
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { isTouchInput } from '../game/touch';

export type TipContent = ComponentChildren | (() => ComponentChildren);

interface TipState { content: TipContent; anchor: HTMLElement; side: 'auto' | 'right' | 'left' | 'top' | 'bottom' }

let current: TipState | null = null;
/** Tooltip waiting out the show delay (its content follows re-renders too). */
let pending: TipState | null = null;
let showTimer = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

export function showTip(content: TipContent, anchor: HTMLElement, side: TipState['side'] = 'auto'): void {
  window.clearTimeout(showTimer);
  pending = { content, anchor, side };
  // Small delay avoids flicker when the pointer sweeps across a row of icons.
  showTimer = window.setTimeout(() => { current = pending; pending = null; emit(); }, current ? 0 : 90);
}
export function hideTip(): void {
  window.clearTimeout(showTimer);
  pending = null;
  if (current) { current = null; emit(); }
}

/**
 * The anchor re-rendered: a tooltip showing for it takes the new content (a button whose text
 * changes under a still cursor, e.g. End Turn → Enemy Turn), or goes when there is none now.
 */
function refreshFor(el: HTMLElement, content: TipContent | null, side: TipState['side']): void {
  if (current && current.anchor === el) {
    if (content == null) hideTip();
    else if (current.content !== content || current.side !== side) { current = { content, anchor: el, side }; emit(); }
  } else if (pending && pending.anchor === el) {
    if (content == null) hideTip();
    else pending = { content, anchor: el, side };
  }
}

/** How long (ms) a finger rests on a button before its tooltip shows in place of the press. */
const TIP_HOLD_MS = 450;
let holdTimer = 0;
/** The click that ends a hold must not press the button the tooltip was asked about. */
let swallowClick = false;

/** A button that would do something when tapped (its tooltip then waits for a hold). */
function isLiveButton(el: HTMLElement): boolean {
  const b = el.closest('button, [role="button"], a') as HTMLElement | null;
  return !!b && !(b as HTMLButtonElement).disabled && b.getAttribute('aria-disabled') !== 'true' && !b.classList.contains('is-disabled');
}

/** Event handlers that attach a tooltip to any element. */
export function tip(content: TipContent | null | undefined | false, side: TipState['side'] = 'auto') {
  const c = content == null || content === false ? null : content;
  // A fresh ref callback runs on every render of the anchor (Preact calls it with null, then the element).
  const ref = (el: unknown) => { if (el instanceof HTMLElement) refreshFor(el, c, side); };
  if (c === null) return { ref };
  return {
    ref,
    onMouseEnter: (e: MouseEvent) => {
      // The mouse events a tap is followed by: only where the tap did nothing else.
      const el = e.currentTarget as HTMLElement;
      if (isTouchInput() && isLiveButton(el)) return;
      showTip(c, el, side);
    },
    onMouseLeave: () => { if (!isTouchInput()) hideTip(); },
    onTouchStart: (e: TouchEvent) => {
      const el = e.currentTarget as HTMLElement;
      window.clearTimeout(holdTimer);
      if (e.touches.length !== 1 || !isLiveButton(el)) return;
      holdTimer = window.setTimeout(() => { swallowClick = true; showTip(c, el, side); }, TIP_HOLD_MS);
    },
    onTouchMove: () => window.clearTimeout(holdTimer),
    onTouchEnd: () => window.clearTimeout(holdTimer),
    onTouchCancel: () => window.clearTimeout(holdTimer),
  };
}

export function TooltipLayer() {
  const [, setTick] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    const hide = () => hideTip();
    window.addEventListener('blur', hide);
    // Touch: any new touch puts the tooltip away (the tap or hold that follows may show another),
    // and the click ending a hold is dropped.
    const onDown = (e: PointerEvent) => { if (e.pointerType !== 'mouse') { swallowClick = false; hideTip(); } };
    const onClick = (e: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('click', onClick, true);
    return () => {
      listeners.delete(fn); window.removeEventListener('blur', hide);
      window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('click', onClick, true);
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !current) return;
    const a = current.anchor.getBoundingClientRect();
    const t = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, m = 8;
    const fits = {
      right: a.right + m + t.width < vw,
      left: a.left - m - t.width > 0,
      bottom: a.bottom + m + t.height < vh,
      top: a.top - m - t.height > 0,
    };
    let side = current.side;
    if (side === 'auto' || !fits[side]) side = fits.bottom ? 'bottom' : fits.top ? 'top' : fits.right ? 'right' : 'left';
    let x: number, y: number;
    if (side === 'bottom' || side === 'top') {
      x = a.left + a.width / 2 - t.width / 2;
      y = side === 'bottom' ? a.bottom + m : a.top - m - t.height;
    } else {
      x = side === 'right' ? a.right + m : a.left - m - t.width;
      y = a.top + a.height / 2 - t.height / 2;
    }
    x = Math.max(m, Math.min(vw - t.width - m, x));
    y = Math.max(m, Math.min(vh - t.height - m, y));
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    el.style.opacity = '1';
  });

  // The anchor may disappear without a mouseleave (panel re-render, modal closed).
  if (current && !current.anchor.isConnected) current = null;
  if (!current) return null;
  const c = current.content;
  return (
    <div class="tooltip" ref={ref} style={{ opacity: 0 }} role="tooltip">
      {typeof c === 'function' ? (c as () => ComponentChildren)() : c}
    </div>
  );
}
