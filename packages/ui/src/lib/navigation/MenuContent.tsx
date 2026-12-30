import { type ComponentType } from 'react';
import { styled } from '@mui/material/styles';
import { menuLayout as layout } from '../styles/theme/workspace';

export interface MenuAction {
  id: string;
  label: string;
  Icon?: ComponentType<{ size?: number | string }>;
  shortcut?: string;
  detail?: string;
  disabledReason?: string;
  danger?: boolean;
  onSelect: () => void;
}

export interface ActionGroup<Item = MenuAction> {
  label?: string;
  items: readonly Item[];
}

export const menuPaper = {
  width: layout.width,
  backgroundColor: 'var(--rc-panel)',
  backgroundImage: 'none',
  border: 'solid var(--rc-divider)',
  borderWidth: layout.border,
  borderRadius: 'var(--rc-panel-radius)',
  boxShadow: 'var(--rc-shadow)',
};

export const menuRow = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--rc-gap)',
  paddingInline: layout.rowInset,
  minHeight: 'var(--rc-control-height)',
  borderRadius: 'var(--rc-control-radius)',
  fontFamily: 'var(--rc-ui)',
  fontSize: layout.text,
  fontWeight: layout.weight,
  color: 'var(--rc-text)',
  whiteSpace: 'normal',
  overflowWrap: 'anywhere',
  '& > svg': { flexShrink: 0 },
  '&:hover, &.Mui-focusVisible, &[data-active=true]': {
    backgroundColor: 'var(--rc-tint)',
  },
  '&[data-divider=true]': {
    borderTop: 'solid var(--rc-divider)',
    borderTopWidth: layout.border,
  },
  '&[data-danger=true]': { color: 'var(--rc-critical)' },
  '&[aria-disabled=true]': { color: 'var(--rc-inactive)', opacity: 1 },
  '@media (pointer: coarse)': { minHeight: 'var(--rc-touch-height)' },
} as const;

export const GroupLabel = styled('span')({
  display: 'block',
  padding: layout.groupInset,
  fontSize: layout.detail,
  color: 'var(--rc-muted)',
  textTransform: 'uppercase',
  fontWeight: 'var(--rc-heading-weight)',
});

const Detail = styled('small')({
  display: 'block',
  marginInlineStart: 'auto',
  fontSize: layout.detail,
  color: 'var(--rc-muted)',
  fontWeight: 'normal',
});

export function MenuContent({
  item,
  reasonId,
}: {
  item: Omit<MenuAction, 'onSelect'>;
  reasonId: string;
}) {
  const { Icon, label, disabledReason, detail, shortcut } = item;
  return (
    <>
      {Icon && <Icon size={layout.icon} aria-hidden="true" />}
      <span>
        {label}
        {(disabledReason || detail) && (
          <Detail id={reasonId}>{disabledReason ?? detail}</Detail>
        )}
      </span>
      {shortcut && <Detail aria-hidden="true">{shortcut}</Detail>}
    </>
  );
}
