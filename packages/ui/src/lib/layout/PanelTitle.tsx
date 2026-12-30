import { forwardRef, type ReactNode } from 'react';
import { styled } from '@mui/material/styles';
import { panelTitleLayout as layout } from '../styles/theme/workspace';

const TitleRow = styled('div')({
  display: 'flex',
  alignItems: 'center',
  flexShrink: 0,
  minHeight: layout.height,
  marginBlock: layout.insetBlock,
  marginInlineStart: layout.insetStart,
  marginInlineEnd: layout.insetEnd,
  gap: layout.gap,
});

const Heading = styled('h2')({
  flex: 1,
  minWidth: 0,
  margin: 0,
  overflowWrap: 'anywhere',
  color: 'var(--rc-heading)',
  fontFamily: 'var(--rc-ui)',
  fontSize: layout.text,
  fontWeight: 'var(--rc-heading-weight)',
  letterSpacing: layout.tracking,
  '&:focus-visible': {
    outline: 'var(--rc-focus-width) solid var(--rc-focus)',
    outlineOffset: 'var(--rc-focus-width)',
  },
});

export interface PanelTitleProps {
  id?: string;
  title: string;
  actions?: ReactNode;
  hideButton?: ReactNode;
}

/** The heading receives focus when a keyboard shortcut opens its panel. */
export const PanelTitle = forwardRef<HTMLHeadingElement, PanelTitleProps>(
  function PanelTitle({ id, title, actions, hideButton }, ref) {
    return (
      <TitleRow>
        <Heading ref={ref} id={id} tabIndex={-1}>
          {title}
        </Heading>
        {actions}
        {hideButton}
      </TitleRow>
    );
  },
);
