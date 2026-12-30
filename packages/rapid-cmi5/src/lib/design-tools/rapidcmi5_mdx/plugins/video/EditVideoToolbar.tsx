import React from 'react';
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';
import { openEditVideoDialog$ } from './index';
import { usePublisher, useCellValues } from '@mdxeditor/gurx';
import { readOnly$ } from '@mdxeditor/editor';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $getNodeByKey } from 'lexical';

import { Paper, Stack } from '@mui/material';
import { Settings2, Trash2 } from 'lucide-react';
import { ToolButton } from '@rapid-cmi5/ui';

export interface EditVideoToolbarProps {
  nodeKey: string;
  videoSource: string;
  initialVideoPath: string | null;
  title: string;
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  width?: number | string;
  height?: number | string;
  autoplay?: boolean;
  captionSrc?: string;
}

export function EditVideoToolbar({
  nodeKey,
  videoSource,
  initialVideoPath,
  title,
  rest,
  width,
  height,
  autoplay,
  captionSrc,
}: EditVideoToolbarProps): JSX.Element {
  const openEditVideoDialog = usePublisher(openEditVideoDialog$);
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
        label="Edit Video Settings"
        Icon={Settings2}
        disabled={readOnly}
        onClick={() => {
          openEditVideoDialog({
            nodeKey,
            initialValues: {
              src: initialVideoPath || videoSource,
              title,
              rest,
              width,
              height,
              autoplay,
              captionSrc,
            },
          });
        }}
      />
      <ToolButton
        compact
        label="Delete Video"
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
