import type { LexicalEditor } from 'lexical';
import { useEffect, useState } from 'react';
import { elementIn } from './slideElement';

export function useImageLayer(editor: LexicalEditor, imageId: string) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const slide = editor.getRootElement()?.closest('.mdxeditor');
    if (!slide) return;
    const id = 'image-labels-' + imageId;
    let current: HTMLElement | undefined;
    // Replacing or restoring the image can mount a new layer with the same id.
    const locate = () => {
      if (current && slide.contains(current) && current.id === id) return;
      current = elementIn(slide, id);
      setTarget(current ?? null);
    };
    const observer = new MutationObserver(locate);
    observer.observe(slide, {
      childList: true,
      subtree: true,
      attributeFilter: ['id'],
    });
    locate();
    return () => observer.disconnect();
  }, [editor, imageId]);
  return target;
}
