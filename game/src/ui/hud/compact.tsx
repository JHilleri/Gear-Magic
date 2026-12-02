// Small screens and touch: the unit and tile panels fold to a short header so the map stays in
// view, and carry a close button (a finger has no right-click to deselect with). Both buttons are
// hidden by CSS where they are not needed (styles.css, "compact HUD").
import { useState } from 'preact/hooks';
import { cls } from '../util';

/** Folded state per panel, kept while panels come and go with the selection. */
const folded: Record<string, boolean> = { unit: true, tile: true };

export function useFold(id: 'unit' | 'tile'): [boolean, () => void] {
  const [, tick] = useState(0);
  return [folded[id], () => { folded[id] = !folded[id]; tick((t) => t + 1); }];
}

export function PanelTools({ folded: isFolded, onFold, onClose, what }: { folded: boolean; onFold: () => void; onClose: () => void; what: string }) {
  return (
    <div class="panel-tools">
      <button type="button" class={cls('panel-tool fold-btn', !isFolded && 'open')} onClick={onFold} aria-expanded={!isFolded}
        aria-label={isFolded ? `Show everything about ${what}` : `Show less about ${what}`}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4.2 6 8.2l4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>
      <button type="button" class="panel-tool close-btn" onClick={onClose} aria-label={`Close ${what}`}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
      </button>
    </div>
  );
}
