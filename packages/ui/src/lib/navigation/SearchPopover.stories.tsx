import { useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronsUpDown,
  Plus,
  Table,
  Video,
} from 'lucide-react';
import { ToolbarButton } from '../inputs/buttons/ToolButton';
import { SearchPopover } from './SearchPopover';

export default { title: 'Workspace/Search popover', component: SearchPopover };

export function Courses() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [course, setCourse] = useState('Network foundations');
  return (
    <>
      <ToolbarButton
        Icon={ChevronsUpDown}
        label={course}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        onClick={(event) => setAnchor(event.currentTarget)}
      />
      <SearchPopover
        label="Search courses"
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        selectedId={course}
        emptyText="No matching courses"
        groups={[
          {
            label: 'Courses',
            items: [
              'Network foundations',
              'Packet delivery',
              'Network operations',
            ].map((label) => ({
              id: label,
              label,
              Icon: course === label ? Check : BookOpen,
              onSelect: () => setCourse(label),
            })),
          },
        ]}
      />
    </>
  );
}

export function Insert() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [block, setBlock] = useState('');
  const items = [
    {
      id: 'table',
      label: 'Table',
      Icon: Table,
      shortcut: '/table',
      onSelect: () => setBlock('Table'),
    },
    {
      id: 'video',
      label: 'Video',
      Icon: Video,
      shortcut: '/video',
      onSelect: () => setBlock('Video'),
    },
  ];
  return (
    <>
      <ToolbarButton
        Icon={Plus}
        label="Insert"
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        onClick={(event) => setAnchor(event.currentTarget)}
      />
      <SearchPopover
        label="Search blocks"
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        groups={(query) => [
          {
            label: 'Blocks',
            items: items.filter((item) =>
              item.shortcut.includes(query.toLowerCase()),
            ),
          },
        ]}
      />
      <output>{block}</output>
    </>
  );
}
