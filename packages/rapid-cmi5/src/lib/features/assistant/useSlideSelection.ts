import { useCallback, useEffect, useRef, useState } from 'react';
import { chatLayout } from '@rapid-cmi5/ui';

interface Selected {
  text: string;
  range: Range;
}

/**
 * The highlights of the page. The shared type settings do not know that they are a
 * map. Adding those types here would add them to every project that is built with it.
 */
const highlights = () => CSS.highlights as unknown as Map<string, Highlight>;

const slideField = '[data-slide-mark] [contenteditable="true"]';

/** The text that is selected on the slide now, null without one, and nothing outside of a slide. */
function readSelection(): Selected | null | undefined {
  const selection = document.getSelection();
  const node = selection?.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  if (!selection?.rangeCount || !element?.closest(slideField)) return undefined;
  const text = selection.toString().trim();
  return text ? { text, range: selection.getRangeAt(0).cloneRange() } : null;
}

/**
 * The text that the author selected on the slide. It stays selected while the
 * author writes in the chat, where the page would show no selection any more.
 */
export function useSlideSelection(isUsed: boolean, slide: number | undefined) {
  const [selected, setSelected] = useState<Selected | null>(null);
  const taken = useRef<Selected | null>(null);

  useEffect(() => {
    if (!isUsed || slide === undefined) return undefined;
    const update = () => {
      const now = readSelection();
      if (now !== undefined) setSelected(now);
    };
    update();
    document.addEventListener('selectionchange', update);
    return () => {
      document.removeEventListener('selectionchange', update);
      setSelected(null);
      taken.current = null;
    };
  }, [isUsed, slide]);

  useEffect(() => {
    if (!selected || typeof Highlight === 'undefined') return undefined;
    highlights().set(chatLayout.selection, new Highlight(selected.range));
    return () => {
      highlights().delete(chatLayout.selection);
    };
  }, [selected]);

  /** Gives the text for a message and lets go of it. */
  const take = useCallback(() => {
    taken.current = selected;
    setSelected(null);
    // The range collapses when its text is no longer on the slide.
    return selected?.range.collapsed ? undefined : selected?.text;
  }, [selected]);

  /** Selects the text of the last message again, unless the author has selected another one. */
  const giveBack = () => setSelected((now) => now ?? taken.current);

  return { hasSelection: selected !== null, take, giveBack };
}
