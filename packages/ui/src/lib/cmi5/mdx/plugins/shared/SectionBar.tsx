import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import { Alert, Button, IconButton, Stack, Tooltip } from '@mui/material';
import type { ContainerDirective } from 'mdast-util-directive';
import { MouseEvent, ReactElement, useEffect, useRef, useState } from 'react';
import { FieldCaptureError } from '../../../../forms/autoSave';
import { SectionName } from './SectionName';
import {
  Block,
  SectionChange,
  Sections,
  takeSectionFocus,
  useSections,
} from './useSections';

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
}

interface BarButtonProps {
  label: string;
  icon: ReactElement;
  isOff?: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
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

/**
 * A button that can be off keeps the focus, which would otherwise fall into the
 * slide when a section reaches the end.
 */
function BarButton({ label, icon, isOff, onClick, buttonRef }: BarButtonProps) {
  return (
    // On a narrow screen the label can lie over the offer to undo a removal.
    <Tooltip title={label} disableInteractive>
      <IconButton
        ref={buttonRef}
        size="small"
        aria-label={label}
        aria-disabled={isOff}
        sx={{ opacity: isOff ? 0.4 : 1 }}
        onMouseDown={(event) => {
          // The first press has moved the focus to where the author goes on.
          if (isSecondClick(event)) event.preventDefault();
        }}
        onClick={(event) => {
          if (!isOff) onClick(event);
        }}
      >
        {icon}
      </IconButton>
    </Tooltip>
  );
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
}: SectionBarProps) {
  const { changeSections, putBack } = useSections(
    { lexicalNode, parentEditor },
    index,
  );
  const [error, setError] = useState<string>();
  const [nameAnchor, setNameAnchor] = useState<HTMLButtonElement | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const forwardRef = useRef<HTMLButtonElement>(null);
  const renameRef = useRef<HTMLButtonElement>(null);

  // A change replaces the block, so the button that was pressed is gone.
  useEffect(() => {
    switch (takeSectionFocus({ lexicalNode, parentEditor }, index)) {
      case 'back':
        backRef.current?.focus();
        break;
      case 'forward':
        forwardRef.current?.focus();
        break;
      case 'rename':
        renameRef.current?.focus();
        break;
      case 'name':
        renameRef.current?.focus();
        setNameAnchor(renameRef.current);
        break;
      case 'section':
        focusSection();
        break;
    }
  }, [focusSection, index, lexicalNode, parentEditor]);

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

  return (
    <Stack>
      <Stack direction="row" sx={{ flexWrap: 'wrap' }}>
        <BarButton
          buttonRef={renameRef}
          label={`Rename ${noun}`}
          icon={<EditIcon fontSize="small" />}
          isOff={count === 0}
          onClick={(event) => setNameAnchor(event.currentTarget)}
        />
        <BarButton
          buttonRef={backRef}
          label={`Move ${noun} ${isVertical ? 'up' : 'left'}`}
          icon={
            isVertical ? (
              <ArrowUpwardIcon fontSize="small" />
            ) : (
              <ArrowBackIcon fontSize="small" />
            )
          }
          isOff={index === 0}
          onClick={() => moveOnClick(index - 1)}
        />
        <BarButton
          buttonRef={forwardRef}
          label={`Move ${noun} ${isVertical ? 'down' : 'right'}`}
          icon={
            isVertical ? (
              <ArrowDownwardIcon fontSize="small" />
            ) : (
              <ArrowForwardIcon fontSize="small" />
            )
          }
          isOff={index >= count - 1}
          onClick={() => moveOnClick(index + 1)}
        />
        <BarButton
          label={`Add ${noun}`}
          icon={<AddIcon fontSize="small" />}
          onClick={(event) => {
            if (!isSecondClick(event)) add();
          }}
        />
        {count > 1 && (
          <BarButton
            label={`Remove ${noun}`}
            icon={<DeleteOutlineIcon fontSize="small" />}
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
          Section removed
        </Alert>
      )}
      {error && (
        <Alert severity="error" onClose={() => setError(undefined)}>
          {error}
        </Alert>
      )}
      {nameAnchor && (
        <SectionName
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
  );
}
