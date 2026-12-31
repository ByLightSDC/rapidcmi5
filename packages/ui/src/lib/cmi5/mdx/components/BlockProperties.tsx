import type { LexicalEditor } from 'lexical';
import { createContext, useContext } from 'react';
import { styled } from '@mui/material/styles';
import { propertiesLayout } from '../../../styles/theme/workspace';
import { SlidersHorizontal } from 'lucide-react';
import { ToolbarButton } from '../../../inputs/buttons/ToolButton';

interface BlockProperties {
  selected: string | null;
  target: HTMLElement | null;
  actions?: HTMLElement | null;
  show: (key: string, opener: HTMLElement, editor?: LexicalEditor) => boolean;
  removers?: Map<string, () => void>;
}

/** The editor owns the pane. Each block owns its settings and any pending draft. */
export const BlockPropertiesContext = createContext<BlockProperties | null>(
  null,
);

export function BlockSettingsButton({
  blockKey,
  onOpen,
}: {
  blockKey: string;
  onOpen: () => void;
}) {
  const pane = useContext(BlockPropertiesContext);
  return (
    <ToolbarButton
      label={pane ? 'Block properties' : 'Block Appearance'}
      size="small"
      Icon={SlidersHorizontal}
      onClick={(event) => {
        event.stopPropagation();
        if (!pane?.show(blockKey, event.currentTarget)) onOpen();
      }}
    />
  );
}

/** Mark the block outside its content so authors can still select text. */
export const PropertiesFrame = styled('div')({
  display: 'flex',
  minHeight: 0,
  minWidth: 0,
  flex: 1,
  // The lesson and any explicit width still take precedence.
  '& .slide-body:not([data-course-width]) .mdxeditor-root-contenteditable > div > [contenteditable] > :is([data-lexical-decorator]:has([data-rc-block-actions]), p:has([data-editor-block-type="image"])):not(:has([data-block-override]))':
    {
      maxWidth: 'var(--rc-reading-width)',
      marginInline: 'auto',
    },
  '& [data-rc-grip-target]': {
    outline: 'var(--rc-focus-width) solid var(--rc-focus)',
  },
  '& [data-rc-selected-block]': {
    position: 'relative',
    '&::before': {
      content: '""',
      position: 'absolute',
      inset: propertiesLayout.selectionInset,
      outline: 'var(--rc-focus-width) solid var(--rc-focus)',
      borderRadius: propertiesLayout.selectionRadius,
      opacity: propertiesLayout.selectionOpacity,
      pointerEvents: 'none',
    },
  },
});
