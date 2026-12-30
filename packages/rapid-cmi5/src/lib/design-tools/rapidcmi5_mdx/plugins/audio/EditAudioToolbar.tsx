import React from 'react';
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';
import { openEditAudioDialog$ } from './index';
import { usePublisher, useCellValues } from '@mdxeditor/gurx';
import { readOnly$ } from '@mdxeditor/editor';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $getNodeByKey } from 'lexical';

import { Paper, Stack } from '@mui/material';
import { Settings2, Trash2 } from 'lucide-react';
import { ToolButton } from '@rapid-cmi5/ui';

export interface EditAudioToolbarProps {
  nodeKey: string;
  audioSource: string;
  initialAudioPath: string | null;
  title: string;
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  autoplay?: boolean;
  captionSrc?: string;
}

export function EditAudioToolbar({
  nodeKey,
  audioSource,
  initialAudioPath,
  title,
  rest,
  autoplay,
  captionSrc,
}: EditAudioToolbarProps): JSX.Element {
  const openEditAudioDialog = usePublisher(openEditAudioDialog$);
  const [editor] = useLexicalComposerContext();
  const [readOnly] = useCellValues(readOnly$);

  return (
    <Stack
      component={Paper}
      variant="outlined"
      direction="row"
      sx={{ position: 'absolute', bottom: '100%', right: 0 }}
    >
      <ToolButton
        compact
        label="Edit Audio Settings"
        Icon={Settings2}
        disabled={readOnly}
        onClick={() => {
          openEditAudioDialog({
            nodeKey,
            initialValues: {
              src: initialAudioPath || audioSource,
              title,
              rest,
              autoplay,
              captionSrc,
            },
          });
        }}
      />
      <ToolButton
        compact
        label="Delete Audio"
        Icon={Trash2}
        disabled={readOnly}
        onClick={(e) => {
          e.preventDefault();
          editor.update(() => {
            $getNodeByKey(nodeKey)?.remove();
          });
        }}
      />
    </Stack>
  );
}
