import { REDO_COMMAND, UNDO_COMMAND } from 'lexical';

const isTextField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.matches(
      'textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"])',
    ));

/** The command of the keys for Undo or Redo. A text field keeps its own. */
export function historyCommandOf(event: KeyboardEvent) {
  if ((!event.ctrlKey && !event.metaKey) || event.altKey) return undefined;
  const key = event.key.toLowerCase();
  if (key !== 'z' && (key !== 'y' || event.shiftKey)) return undefined;
  if (isTextField(event.target)) return undefined;
  return key === 'y' || event.shiftKey ? REDO_COMMAND : UNDO_COMMAND;
}
