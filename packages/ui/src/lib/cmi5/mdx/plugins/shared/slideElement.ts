import type { LexicalEditor } from 'lexical';

/** Finds the first element with this id inside the given part of the page. */
export function elementIn(root: Element | null | undefined, id: string) {
  return Array.from(root?.querySelectorAll<HTMLElement>('[id]') ?? []).find(
    (element) => element.id === id,
  );
}

/**
 * Finds an element of the slide that holds the block. The ids come from the
 * author, and Preview shows a slide that is also open in the editor behind it.
 */
export function slideElement(blockEditor: LexicalEditor, id: string) {
  return elementIn(blockEditor.getRootElement()?.closest('.mdxeditor'), id);
}
