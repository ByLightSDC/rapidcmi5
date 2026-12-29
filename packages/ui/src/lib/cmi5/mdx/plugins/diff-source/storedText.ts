import { invertedEffects } from '@codemirror/commands';
import { Compartment, StateEffect, StateField } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/** The text of the source view is still the one that it opened with. */
export const openedText = Symbol('openedText');

type StoredText = string | typeof openedText | undefined;

export const setStoredText = StateEffect.define<StoredText>();

/**
 * How the file holds the text in the source view. An edit leaves nothing of it,
 * also when it ends at the same text, while Undo and Redo bring it back.
 */
export const storedText = StateField.define<StoredText>({
  create: () => openedText,
  update: (stored, { docChanged, effects }) =>
    effects.reduce<StoredText>(
      (text, effect) => (effect.is(setStoredText) ? effect.value : text),
      docChanged ? undefined : stored,
    ),
});

export const storedTextExtension = [
  storedText,
  invertedEffects.of(({ docChanged, startState }) =>
    docChanged ? [setStoredText.of(startState.field(storedText))] : [],
  ),
];

/** Holds the setup of the source view, which includes its Undo history. */
export const sourceSetup = new Compartment();

/** Drops every step of the source view. */
export function restartHistory(view: EditorView) {
  const setup = sourceSetup.get(view.state) ?? [];
  // The history only starts again when it was gone for a moment.
  for (const extension of [[], setup]) {
    view.dispatch({ effects: sourceSetup.reconfigure(extension) });
  }
}
