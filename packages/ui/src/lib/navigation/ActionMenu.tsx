import { useId } from 'react';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import ListSubheader from '@mui/material/ListSubheader';
import { styled } from '@mui/material/styles';
import { menuLayout } from '../styles/theme/workspace';
import {
  type ActionGroup,
  GroupLabel,
  MenuContent,
  menuPaper,
  menuRow,
} from './MenuContent';

export type { ActionGroup, MenuAction } from './MenuContent';

export interface ActionMenuProps {
  id?: string;
  label: string;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  groups: readonly ActionGroup[];
  onExited?: () => void;
}

const MenuSurface = styled(Menu)({
  '& .MuiMenu-paper': menuPaper,
  '& .MuiMenu-list': { padding: menuLayout.inset },
  '& .MuiListSubheader-root': {
    lineHeight: 'inherit',
    background: 'transparent',
  },
});

const Entry = styled(MenuItem)(menuRow);

/** The trigger owns the anchor. The menu closes before handing off to the selected action. */
export function ActionMenu({
  id,
  label,
  anchorEl,
  onClose,
  groups,
  onExited,
}: ActionMenuProps) {
  const prefix = useId();
  return (
    <MenuSurface
      id={id}
      anchorEl={anchorEl}
      open={Boolean(anchorEl)}
      onClose={onClose}
      variant="menu"
      slotProps={{
        list: { 'aria-label': label },
        transition: { onExited },
      }}
    >
      {groups.flatMap((group, index) => {
        if (!group.items.length) return [];
        const entries = group.items.map((item, i) => {
          const reasonId = `${prefix}-${index}-${i}`;
          return (
            <Entry
              key={item.id}
              aria-label={item.label}
              disabled={Boolean(item.disabledReason)}
              aria-describedby={
                item.disabledReason || item.detail ? reasonId : undefined
              }
              data-danger={item.danger}
              data-divider={index > 0 && i === 0 && !group.label}
              onClick={() => {
                if (item.disabledReason) return;
                onClose();
                item.onSelect();
              }}
            >
              <MenuContent item={item} reasonId={reasonId} />
            </Entry>
          );
        });
        if (group.label)
          entries.unshift(
            <ListSubheader
              key={`group-${index}`}
              disableSticky
              disableGutters
              role="presentation"
            >
              <GroupLabel>{group.label}</GroupLabel>
            </ListSubheader>,
          );
        return entries;
      })}
    </MenuSurface>
  );
}
