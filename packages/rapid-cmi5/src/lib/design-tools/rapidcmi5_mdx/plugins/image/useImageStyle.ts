import { $isImageNode } from './ImageNode';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $getNodeByKey } from 'lexical';
import { useEffect, useState } from 'react';

/**
 *  This will allow Style Dialog to be called from the palette button. Effectively separated from ImageDialog.
 * In the future we could move this to a 'hooks' file.
 * @param nodeKey - The image node to be edited.
 * @returns An object containing the current style string and a setter function.
 */
export function useImageStyle(nodeKey: string) {
  const [editor] = useLexicalComposerContext();
  const [imageStyle, setImageStyle] = useState<string>('');

  useEffect(() => {
    if (!imageStyle) return;

    // Otherwise, update.
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if (!$isImageNode(node)) return;

      node.setRest([
        ...node
          .getRest()
          .filter(
            (attr) => attr.type !== 'mdxJsxAttribute' || attr.name !== 'style',
          ),
        { type: 'mdxJsxAttribute', name: 'style', value: imageStyle },
      ]);
    });
  }, [imageStyle, editor, nodeKey]);

  return { imageStyle, setImageStyle };
}
