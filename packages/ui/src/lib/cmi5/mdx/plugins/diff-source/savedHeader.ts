import { invertedEffects, isolateHistory } from '@codemirror/commands';
import { diff } from '@codemirror/merge';
import { Annotation, StateField, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { withLineFeeds } from '../../util/lineFeeds';

/** The header at the start of a slide, with the end of its last line. */
const getHeader = (text: string) =>
  /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/.exec(text)?.[0] ?? '';

/**
 * Gives a text the header that a save wrote. A text whose header is not the one
 * from before the save has a later edit there, so it stays as it is.
 * @param text - The text that the author sees
 * @param before - The text that was saved
 * @param saved - The text as the save wrote it
 */
export function withSavedHeader(text: string, before: string, saved: string) {
  const [shown, from, to] = [text, before, saved].map(withLineFeeds);
  const header = getHeader(from);
  const body = from.slice(header.length);
  return getHeader(shown) === header && to.endsWith(body)
    ? to.slice(0, to.length - body.length) + shown.slice(header.length)
    : text;
}

const isHeaderOfSave = Annotation.define<boolean>();

/** Whether a step of Undo or Redo can have changed the header. */
const hasHeaderStep = StateField.define<boolean>({
  create: () => false,
  update: (hasStep, transaction) =>
    hasStep ||
    (transaction.docChanged &&
      !transaction.annotation(isHeaderOfSave) &&
      Boolean(
        transaction.changes.touchesRange(
          0,
          getHeader(transaction.startState.doc.toString()).trimEnd().length,
        ),
      )),
});

export const savedHeaderExtension = [
  hasHeaderStep,
  // The cursor can be far below, and the author has to see the old header.
  invertedEffects.of((transaction) =>
    transaction.annotation(isHeaderOfSave)
      ? [EditorView.scrollIntoView(0)]
      : [],
  ),
];

/**
 * Shows another header in the source view while the author can type there. Only
 * the letters that differ change, so the cursor stays at its place.
 *
 * Undo leaves the new header alone, because the old one would come back without
 * a sign and count as an edit. A step of the author that changed the header
 * itself does not fit the new one. The new header is then a step of its own.
 */
export function showHeader(view: EditorView, text: string) {
  const shown = view.state.doc.toString();
  const body = shown.slice(getHeader(shown).length);
  const before = shown.slice(0, shown.length - body.length);
  const after = text.slice(0, text.length - body.length);
  view.dispatch({
    changes: diff(before, after).map(({ fromA, toA, fromB, toB }) => ({
      from: fromA,
      to: toA,
      insert: after.slice(fromB, toB),
    })),
    annotations: [
      isHeaderOfSave.of(true),
      view.state.field(hasHeaderStep)
        ? isolateHistory.of('full')
        : Transaction.addToHistory.of(false),
    ],
  });
}
