import { forwardRef, type ReactNode } from 'react';
import { styled } from '@mui/material/styles';
import { learnerLayout } from '../styles/theme/learner';
import { productTokens } from '../styles/theme/tokens';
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
  '&[data-surface="files"]': layout.files,
  '&[data-surface="properties"]': layout.properties,
  '&[data-compact]': {
    flexWrap: 'wrap',
    marginBlock: 0,
    marginInline: layout.gap,
    '& h2': { flexBasis: 'auto' },
  },
  '&[data-surface="form"]': { margin: 0 },
  '&[data-surface="reading"]': {
    marginBlock: learnerLayout.contentsTitle.inset,
    marginInlineStart: learnerLayout.contentsTitle.start,
    marginInlineEnd: learnerLayout.contentsTitle.end,
    gap: learnerLayout.contentsTitle.gap,
    '& h2': {
      fontSize: productTokens.font.size.s,
      lineHeight: learnerLayout.panelTitleLeading,
      letterSpacing: learnerLayout.panelTitleTracking,
      fontFamily: 'var(--rc-heading-font)',
    },
  },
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
  compact?: boolean;
  variant?: 'reading' | 'files' | 'properties' | 'form';
  id?: string;
  title: string;
  actions?: ReactNode;
  hideButton?: ReactNode;
}

/** The heading receives focus when a keyboard shortcut opens its panel. */
export const PanelTitle = forwardRef<HTMLHeadingElement, PanelTitleProps>(
  function PanelTitle(
    { id, title, actions, hideButton, compact, variant },
    ref,
  ) {
    return (
      <TitleRow data-compact={compact || undefined} data-surface={variant}>
        <Heading
          as={variant === 'form' ? 'h3' : 'h2'}
          ref={ref}
          id={id}
          tabIndex={-1}
        >
          {title}
        </Heading>
        {actions}
        {hideButton}
      </TitleRow>
    );
  },
);
