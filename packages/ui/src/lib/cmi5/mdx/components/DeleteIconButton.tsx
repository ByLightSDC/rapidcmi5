import { useContext, useState, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@mui/material';
import { ActionMenu, type MenuAction } from '../../../navigation/ActionMenu';
import {
  insertParagraphAfter,
  type BlockPosition,
} from './insertParagraphAfter';
import { useButtonKeys } from '../plugins/shared/useButtonKeys';
import {
  CornerDownLeft,
  Ellipsis,
  Trash2,
  PaintBucket,
  Pencil,
  SlidersHorizontal,
} from 'lucide-react';
import { ToolButton } from '../../../inputs/buttons/ToolButton';
import { controlSizes } from '../../../styles/theme/controls';
import { BlockPropertiesContext } from './BlockProperties';

export interface BlockSettings {
  title: string;
  onOpen?: () => void;
  onConfigure?: (anchor: HTMLButtonElement) => void;
  backgroundColor?: string;
  onBackground?: (anchor: HTMLButtonElement) => void;
  commands?: readonly MenuAction[];
}

export function useBlockRemover(
  blockKey: string | undefined,
  onDelete: (payload: undefined) => void,
) {
  const removers = useContext(BlockPropertiesContext)?.removers;
  useLayoutEffect(() => {
    if (!blockKey || !removers) return;
    removers.set(blockKey, () => onDelete(undefined));
    return () => {
      removers.delete(blockKey);
    };
  }, [blockKey, removers, onDelete]);
}

export function BlockDeleteButton({
  settings,
  onDelete,
  blockKey,
  after,
}: {
  onDelete: (payload: undefined) => void;
  blockKey?: string;
  after?: BlockPosition;
  settings?: BlockSettings;
}) {
  const pane = useContext(BlockPropertiesContext);
  useBlockRemover(blockKey, onDelete);
  const target = pane?.selected === blockKey ? pane?.actions : null;
  const remove = () => onDelete(undefined);
  return (
    <>
      {pane?.removers && !settings ? null : after ? (
        <BlockMenu settings={settings} after={after} remove={remove} />
      ) : (
        <ToolButton
          compact
          label="delete"
          hint="Delete"
          Icon={Trash2}
          onClick={remove}
        />
      )}
      {target &&
        createPortal(
          <Button
            fullWidth
            color="error"
            sx={{ justifyContent: 'flex-start' }}
            startIcon={<Trash2 size={controlSizes.smallIcon} />}
            onClick={remove}
          >
            Delete block
          </Button>,
          target,
        )}
    </>
  );
}
export default BlockDeleteButton;

function BlockMenu({
  settings,
  after,
  remove,
}: {
  settings?: BlockSettings;
  after: BlockPosition;
  remove: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const ref = useButtonKeys<HTMLButtonElement>();
  const pane = useContext(BlockPropertiesContext);
  const appearance: MenuAction[] = [];
  if (settings?.onConfigure) {
    const configure = settings.onConfigure;
    appearance.push({
      id: 'configure',
      label: 'Edit Settings',
      Icon: Pencil,
      onSelect: () => {
        pending.current = () => {
          if (ref.current) configure(ref.current);
        };
      },
    });
  }
  if (settings?.onOpen) {
    const open = settings.onOpen;
    appearance.push({
      id: 'appearance',
      label: pane ? 'Block properties' : 'Block Appearance',
      Icon: SlidersHorizontal,
      onSelect: () => {
        pending.current = () => {
          if (
            !ref.current ||
            !pane?.show(
              after.lexicalNode.getKey(),
              ref.current,
              after.parentEditor,
            )
          )
            open();
        };
      },
    });
  }
  if (settings?.onBackground) {
    const open = settings.onBackground;
    appearance.push({
      id: 'background',
      label: 'Background Color',
      detail: settings.backgroundColor || 'No background',
      Icon: ({ size }) => (
        <PaintBucket
          size={size}
          color={
            settings.backgroundColor &&
            CSS.supports('color', settings.backgroundColor)
              ? settings.backgroundColor
              : undefined
          }
        />
      ),
      onSelect: () => {
        pending.current = () => {
          if (ref.current) open(ref.current);
        };
      },
    });
  }

  return (
    <>
      <ToolButton
        ref={ref}
        compact
        label={settings ? `${settings.title} settings` : 'More block actions'}
        data-rc-block-actions=""
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        Icon={settings ? SlidersHorizontal : Ellipsis}
        onClick={(event) => {
          event.stopPropagation();
          setAnchor(event.currentTarget);
        }}
      />
      <ActionMenu
        label="Block actions"
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        onExited={() => {
          const action = pending.current;
          pending.current = null;
          action?.();
        }}
        groups={[
          { items: settings?.commands ?? [] },
          { items: appearance },
          {
            items: pane?.removers
              ? []
              : [
                  {
                    id: 'insert',
                    label: 'Insert paragraph after',
                    Icon: CornerDownLeft,
                    onSelect: () => {
                      pending.current = () => insertParagraphAfter(after);
                    },
                  },
                  {
                    id: 'delete',
                    label: 'Delete block',
                    Icon: Trash2,
                    danger: true,
                    onSelect: remove,
                  },
                ],
          },
        ]}
      />
    </>
  );
}
