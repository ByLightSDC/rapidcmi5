import {
  ActionMenu,
  BlockPropertiesContext,
  type MenuAction,
} from '@rapid-cmi5/ui';
import {
  ArrowUp,
  ArrowDown,
  Copy,
  CornerDownLeft,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useContext, useMemo, useRef, useState } from 'react';
import type { LexicalEditor } from 'lexical';
import { blockDetails, changeBlock, type BlockAction } from './blockCommands';

export interface MenuTarget {
  editor: LexicalEditor;
  key: string;
  button: HTMLButtonElement;
}

export function BlockActions({
  target,
  close,
}: {
  target: MenuTarget;
  close: () => void;
}) {
  const { editor, key, button } = target;
  const pane = useContext(BlockPropertiesContext);
  const pending = useRef<() => void>();
  // The author can reopen the menu while its closing transition is still running.
  const [closing, setClosing] = useState<MenuTarget>();
  const block = useMemo(() => blockDetails(editor, key), [editor, key]);
  if (!block) return null;
  const act = (action: BlockAction) => () => {
    pending.current = () =>
      changeBlock(editor, key, action, pane?.removers?.get(key), block.index);
  };
  const items: MenuAction[] = [
    {
      id: 'properties',
      label: 'Block properties',
      Icon: SlidersHorizontal,
      onSelect: () => {
        pending.current = () => {
          if (
            editor.isEditable() &&
            editor.getRootElement()?.isConnected &&
            blockDetails(editor, key)?.index === block.index
          )
            pane?.show(key, button, editor);
        };
      },
    },
  ];
  if (block.duplicate && !block.empty)
    items.push({
      id: 'duplicate',
      label: 'Duplicate',
      Icon: Copy,
      onSelect: act('duplicate'),
    });
  items.push(
    {
      id: 'up',
      label: 'Move up',
      Icon: ArrowUp,
      onSelect: act('up'),
      disabledReason: block.first ? 'Already first' : undefined,
    },
    {
      id: 'down',
      label: 'Move down',
      Icon: ArrowDown,
      onSelect: act('down'),
      disabledReason: block.last ? 'Already last' : undefined,
    },
    {
      id: 'paragraph',
      label: 'Insert paragraph after',
      Icon: CornerDownLeft,
      onSelect: act('paragraph'),
    },
  );
  return (
    <ActionMenu
      label={block.name + ' block actions'}
      anchorEl={closing === target ? null : button}
      onClose={() => setClosing(target)}
      onExited={() => {
        close();
        // A pending form can flush React state only after the menu finishes rendering.
        if (pending.current) queueMicrotask(pending.current);
        else button.focus({ preventScroll: true });
      }}
      groups={[
        { items },
        {
          items: [
            {
              id: 'delete',
              label: 'Delete block',
              danger: true,
              Icon: Trash2,
              onSelect: act('delete'),
              disabledReason: block.empty ? 'This slide is empty' : undefined,
            },
          ],
        },
      ]}
    />
  );
}
