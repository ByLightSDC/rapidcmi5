import { useState } from 'react';
import { ArrowUp, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { ToolButton } from '../inputs/buttons/ToolButton';
import { ActionMenu } from './ActionMenu';

export default { title: 'Workspace/Action menu', component: ActionMenu };

export function SlideOptions() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [action, setAction] = useState('');
  return (
    <>
      <ToolButton
        label="Slide options"
        Icon={Ellipsis}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        onClick={(event) => setAnchor(event.currentTarget)}
      />
      <ActionMenu
        anchorEl={anchor}
        label="Slide options"
        onClose={() => setAnchor(null)}
        groups={[
          {
            label: 'Edit',
            items: [
              {
                id: 'rename',
                Icon: Pencil,
                label: 'Rename',
                shortcut: 'F2',
                onSelect: () => setAction('Rename selected'),
              },
              {
                id: 'move',
                Icon: ArrowUp,
                label: 'Move up',
                disabledReason: 'Already the first slide',
                onSelect: () => setAction('Move selected'),
              },
            ],
          },
          {
            items: [
              {
                id: 'delete',
                Icon: Trash2,
                label: 'Delete slide',
                danger: true,
                onSelect: () => setAction('Delete selected'),
              },
            ],
          },
        ]}
      />
      <output>{action}</output>
    </>
  );
}

export function Assistants() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [chosen, setChosen] = useState('Claude');
  return (
    <>
      <ToolButton
        label="Assistant"
        Icon={Ellipsis}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        onClick={(event) => setAnchor(event.currentTarget)}
      />
      <ActionMenu
        anchorEl={anchor}
        label="Assistant"
        opensAbove
        note="Another assistant starts a new chat."
        onClose={() => setAnchor(null)}
        groups={[
          {
            items: ['Claude', 'Codex'].map((name) => ({
              id: name,
              label: name,
              checked: name === chosen,
              onSelect: () => setChosen(name),
            })),
          },
        ]}
      />
    </>
  );
}
