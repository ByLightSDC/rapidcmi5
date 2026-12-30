import type { ReactNode } from 'react';
import { Stack } from '@mui/material';
import { blockLayout } from '../../../styles/theme/blocks';
import { BlockDeleteButton, type BlockSettings } from './DeleteIconButton';
import type { BlockPosition } from './insertParagraphAfter';
import { removeBlock } from './removeBlock';

export interface BlockHeaderProps extends BlockSettings {
  after: BlockPosition;
  onDelete?: () => void;
  actions?: ReactNode;
  corner?: boolean;
}

export function BlockHeader({
  after,
  onDelete,
  actions,
  corner,
  ...settings
}: BlockHeaderProps) {
  return (
    <Stack
      direction="row"
      gap={1}
      alignItems="center"
      flexWrap="wrap"
      role="group"
      aria-label={settings.title}
      sx={{
        ...blockLayout.actions,
        marginInlineStart: 'auto',
        justifyContent: 'flex-end',
        maxWidth: '100%',
        ...(corner && blockLayout.corner),
      }}
      data-rc-block-header=""
    >
      {actions}
      <BlockDeleteButton
        after={after}
        onDelete={onDelete ?? (() => removeBlock(after))}
        blockKey={after.lexicalNode.getKey()}
        settings={settings}
      />
    </Stack>
  );
}
