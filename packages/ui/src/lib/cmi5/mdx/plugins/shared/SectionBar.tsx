import { createPortal } from 'react-dom';
import { ActionMenu } from '../../../../navigation/ActionMenu';
import { blockLayout } from '../../../../styles/theme/blocks';
import { styled } from '@mui/material/styles';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Pencil,
  Plus,
  Trash2,
  Ellipsis,
} from 'lucide-react';
import { Alert, Button, Stack } from '@mui/material';
import {
  BlockHeader,
  type BlockHeaderProps,
} from '../../components/BlockHeader';
import type { ReactNode } from 'react';
import {
  ToolButton,
  ToolbarButton,
} from '../../../../inputs/buttons/ToolButton';
import type { ContainerDirective } from 'mdast-util-directive';
import { useEffect, useRef, useState } from 'react';
import { FieldCaptureError } from '../../../../forms/autoSave';
import { RenameField } from '../../../../inputs/textfields/RenameField';
import {
  Block,
  SectionChange,
  Sections,
  takeSectionFocus,
  useSections,
} from './useSections';

export const SectionHeading = styled('h3')({
  flex: '1 1 auto',
  '&&': {
    margin: 0,
    fontFamily: 'var(--rc-heading-font)',
    fontWeight: 'var(--rc-heading-weight)',
    fontSize: blockLayout.sectionTitle,
    letterSpacing: blockLayout.sectionTracking,
    lineHeight: blockLayout.sectionLeading,
    '&[data-section="tab"]': blockLayout.tabTitle,
    textAlign: 'start',
    overflowWrap: 'anywhere',
  },
  minWidth: 0,
});
const SectionTitle = styled(Button)({
  width: '100%',
  minWidth: 0,
  justifyContent: 'flex-start',
  textAlign: 'start',
  overflowWrap: 'anywhere',
  padding: 0,
  font: 'inherit',
  letterSpacing: 'inherit',
  color: 'var(--rc-heading)',
});

interface SectionBarProps extends Block {
  /** What the author calls a section, such as "tab". */
  noun: string;
  /** The number of the section that the buttons change. */
  index: number;
  count: number;
  /** The name of that section, as the slide stores it. */
  name: string;
  newSection: ContainerDirective;
  /** Moves the focus to the section with this number, which is open. */
  focusSection: () => void;
  /** Whether the sections follow each other from top to bottom. */
  isVertical?: boolean;
  /** Whether the buttons are inside the section, so that they move with it. */
  isInSection?: boolean;
  collapsed?: boolean;
  addSlot?: HTMLElement | null;
  header?: BlockHeaderProps;
  titleActions?: ReactNode;
  titleRef?: React.RefObject<HTMLElement>;
  headingRef?: React.Ref<HTMLHeadingElement>;
  children?: ReactNode;
}

/** Tells the second press of a double click, which must not change another section. */
const isSecondClick = (event: { detail: number }) => event.detail > 1;

/**
 * Stops the rest of a double click. A change can move the content under the
 * pointer, so the next press would reach something else.
 */
function skipSecondClick() {
  const listeners = new AbortController();
  for (const type of ['mousedown', 'click'] as const) {
    document.addEventListener(
      type,
      (event) => {
        if (isSecondClick(event)) {
          event.preventDefault();
          event.stopPropagation();
        } else {
          listeners.abort();
        }
      },
      { capture: true, signal: listeners.signal },
    );
  }
}

/** The buttons that rename, move, add and remove a section of a block. */
export function SectionBar({
  lexicalNode,
  parentEditor,
  noun,
  index,
  count,
  name,
  newSection,
  focusSection,
  isVertical,
  isInSection,
  collapsed,
  header,
  addSlot,
  titleActions,
  titleRef,
  headingRef,
  children,
}: SectionBarProps) {
  const { changeSections, putBack } = useSections(
    { lexicalNode, parentEditor },
    index,
  );
  const [error, setError] = useState<string>();
  const [nameAnchor, setNameAnchor] = useState<HTMLElement | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<HTMLButtonElement | null>(null);
  const renameRef = useRef<HTMLButtonElement>(null);

  // A change replaces the block, so the button that was pressed is gone.
  useEffect(() => {
    const target = takeSectionFocus({ lexicalNode, parentEditor }, index);
    switch (target) {
      case 'back':
      case 'forward':
        (header ? renameRef : menuRef).current?.focus();
        break;
      case 'rename':
        renameRef.current?.focus();
        break;
      case 'name':
        renameRef.current?.focus();
        setNameAnchor(titleRef?.current ?? renameRef.current);
        break;
      case 'section':
        focusSection();
        break;
    }
  }, [focusSection, index, lexicalNode, parentEditor, header, titleRef]);

  const report = async (result: Promise<Error | undefined>) => {
    const failure = await result;
    const cause =
      failure instanceof FieldCaptureError
        ? 'A field on this slide could not be saved. '
        : '';
    setError(failure && `Nothing was changed. ${cause}${failure.message}`);
  };

  const change = (edit: (sections: Sections) => SectionChange) =>
    report(changeSections(edit));

  const move = (to: number) =>
    change((sections) => {
      sections.splice(to, 0, ...sections.splice(index, 1));
      return { sections, open: to, focus: to < index ? 'back' : 'forward' };
    });

  const moveOnClick = (to: number) => {
    if (isInSection) skipSecondClick();
    move(to);
  };

  const add = () =>
    change((sections) => {
      sections.splice(index + 1, 0, structuredClone(newSection));
      return { sections, open: index + 1, focus: 'name' };
    });

  const remove = () =>
    change((sections) => {
      sections.splice(index, 1);
      return { sections, open: Math.max(index - 1, 0), focus: 'section' };
    });

  const rename = (title: string) =>
    change((sections) => {
      const section = sections[index];
      if ('attributes' in section) {
        section.attributes = { ...section.attributes, title };
      }
      return { sections, open: index, focus: 'rename' };
    });

  const moves = [
    {
      id: 'previous',
      label: `Move ${noun} ${isVertical ? 'up' : 'left'}`,
      Icon: isVertical ? ArrowUp : ArrowLeft,
      disabledReason: index === 0 ? 'Already first' : undefined,
      onSelect: () => moveOnClick(index - 1),
    },
    {
      id: 'next',
      label: `Move ${noun} ${isVertical ? 'down' : 'right'}`,
      Icon: isVertical ? ArrowDown : ArrowRight,
      disabledReason: index >= count - 1 ? 'Already last' : undefined,
      onSelect: () => moveOnClick(index + 1),
    },
  ];
  const addButton = (
    <ToolbarButton
      size="small"
      emphasized
      Icon={Plus}
      label={`Add ${noun}`}
      onClick={(event) => {
        if (!isSecondClick(event)) add();
      }}
    />
  );
  return (
    <>
      {addSlot && createPortal(addButton, addSlot)}
      {header ? (
        <Stack
          direction="row"
          alignItems="center"
          gap={1}
          flexWrap="wrap"
          sx={
            noun === 'tab'
              ? {
                  borderBottom: 'var(--rc-learner-rule)',
                  mb: blockLayout.tabPanelGap,
                }
              : { mb: blockLayout.stepGap }
          }
        >
          <Stack
            sx={{ flex: '1 1 min-content', minWidth: 0, maxWidth: '100%' }}
          >
            {children}
          </Stack>
          <BlockHeader
            {...header}
            actions={addButton}
            commands={[...moves, ...(header.commands ?? [])]}
          />
        </Stack>
      ) : (
        children
      )}
      <Stack
        direction={isInSection ? 'row' : 'column'}
        sx={{
          alignItems: isInSection ? 'center' : undefined,
          flexWrap: 'wrap',
        }}
      >
        <Stack
          direction="row"
          sx={{
            ...blockLayout.actions,
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          {header ? (
            <SectionHeading data-section={noun} ref={headingRef} tabIndex={-1}>
              <SectionTitle
                disabled={!count}
                ref={renameRef}
                aria-label={`Rename ${noun}`}
                onClick={(event) => setNameAnchor(event.currentTarget)}
              >
                {name || 'Untitled'}
              </SectionTitle>
            </SectionHeading>
          ) : (
            !collapsed && (
              <>
                <ToolButton
                  ref={renameRef}
                  compact
                  label={`Rename ${noun}`}
                  Icon={Pencil}
                  disabled={!count}
                  onClick={(event) =>
                    setNameAnchor(titleRef?.current ?? event.currentTarget)
                  }
                />
                <ToolButton
                  ref={menuRef}
                  compact
                  label={`More ${noun} actions`}
                  Icon={Ellipsis}
                  aria-haspopup="menu"
                  aria-expanded={!!menu}
                  onClick={(event) => setMenu(event.currentTarget)}
                />
                <ActionMenu
                  label="Section actions"
                  anchorEl={menu}
                  onClose={() => setMenu(null)}
                  groups={[
                    {
                      items: [
                        ...moves,
                        {
                          id: 'add',
                          label: 'Add section after',
                          Icon: Plus,
                          onSelect: add,
                        },
                      ],
                    },
                  ]}
                />
              </>
            )
          )}
          {titleActions}
          {count > 1 && (
            <ToolbarButton
              size="small"
              iconOnly={isInSection}
              label={`Remove ${noun}`}
              Icon={Trash2}
              onClick={() => {
                skipSecondClick();
                remove();
              }}
            />
          )}
        </Stack>
        {putBack && (
          <Alert
            severity="info"
            role="status"
            action={
              <Button
                size="small"
                onClick={() => {
                  skipSecondClick();
                  report(putBack());
                }}
              >
                Undo
              </Button>
            }
          >
            {noun === 'tab' ? 'Tab' : noun === 'step' ? 'Step' : 'Section'}{' '}
            removed
          </Alert>
        )}
        {error && (
          <Alert severity="error" onClose={() => setError(undefined)}>
            {error}
          </Alert>
        )}
        {nameAnchor && (
          <RenameField
            anchor={nameAnchor}
            label={`Name of the ${noun}`}
            value={name}
            onClose={(title) => {
              setNameAnchor(null);
              if (title !== undefined && title !== name) rename(title);
            }}
          />
        )}
      </Stack>
    </>
  );
}
