// Short human text for what a button does (shown on the button and in the editor).
import type { ButtonW } from './layout';
import { chordLabel } from './keys';

const MODE: Record<string, string> = { hold: ' (hold)', toggle: ' (toggle)', tap: '' };
export function actionLabel(w: Pick<ButtonW, 'kind' | 'action' | 'holdMs' | 'keys' | 'macro' | 'mode'>): string {
  switch (w.kind ?? 'keys') {
    case 'action': return w.action ? w.action + (w.holdMs ? ' (' + w.holdMs + 'ms)' : '') : '';
    case 'keys': return w.keys.length ? chordLabel(w.keys) + (MODE[w.mode] || '') : '';
    case 'macro': return 'Macro (' + w.macro.length + (w.macro.length === 1 ? ' step)' : ' steps)');
  }
}
/** True when the button can do something with the current setup, used to dim buttons that have no action yet. */
export const hasAction = (w: Pick<ButtonW, 'kind' | 'action' | 'keys' | 'macro'>): boolean =>
  (w.kind ?? 'keys') === 'action' ? !!w.action : (w.kind ?? 'keys') === 'keys' ? w.keys.length > 0 : (w.kind === 'macro' ? w.macro.length > 0 : true);
