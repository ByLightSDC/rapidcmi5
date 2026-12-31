import {
  $isDirectiveNode,
  DirectiveEditorProps,
  readOnly$,
  rootEditor$,
  useCellValues,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';
import { IconButton, useTheme, Menu, MenuItem, Tooltip } from '@mui/material';
import { $getNodeByKey, HISTORY_MERGE_TAG } from 'lexical';
import { useEffect, useRef, useState } from 'react';
import { AdmonitionTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import {
  calloutPicker,
  calloutTile,
  calloutLayout,
  calloutColors,
} from '../../../styles/theme/callouts';
import { capitalizeFirstLetter } from '../../../utility/string';
import { calloutKinds } from '../../markdown/components/AdmonitionStyles';
import { editorInPlayback$ } from '../state/vars';

const descriptions: Record<AdmonitionTypeEnum, string> = {
  note: 'Add a detail worth keeping.',
  info: 'Give readers context.',
  abstract: 'Summarize the key ideas.',
  tip: 'Share a practical shortcut.',
  question: 'Prompt reflection.',
  success: 'Show the expected result.',
  warning: 'Flag a potential problem.',
  failure: 'Explain what went wrong.',
  danger: 'Highlight a critical risk.',
  bug: 'Document a known issue.',
  example: 'Show how it works.',
  quote: 'Feature a quotation.',
};

const types = Object.values(AdmonitionTypeEnum).sort(
  (a, b) =>
    Object.keys(calloutKinds).indexOf(a) - Object.keys(calloutKinds).indexOf(b),
);

function navigateTiles(event: React.KeyboardEvent<HTMLUListElement>) {
  const { currentTarget: list, key } = event;
  const items = Array.from(
    list.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  );
  const index = items.findIndex((item) => item === document.activeElement);
  if (index < 0 || !key.startsWith('Arrow')) return;
  const columns = items.filter(
    (item) => item.offsetTop === items[0].offsetTop,
  ).length;
  const step =
    key === 'ArrowDown'
      ? columns
      : key === 'ArrowUp'
        ? -columns
        : key === 'ArrowLeft'
          ? -1
          : 1;
  event.preventDefault();
  event.stopPropagation();
  items[(index + step + items.length) % items.length].focus();
}

/**
 * Lets the author choose another type for a callout. The button lies over the
 * icon in the title row, because a screen reader does not reach
 * a button inside that row, which is a button itself.
 */
export function AdmonitionTypeButton({
  lexicalNode,
  mdastNode,
  parentEditor,
}: Pick<DirectiveEditorProps, 'lexicalNode' | 'mdastNode' | 'parentEditor'>) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [isPlayback, readOnly, rootEditor] = useCellValues(
    editorInPlayback$,
    readOnly$,
    rootEditor$,
  );
  const updateMdastNode = useMdastNodeUpdater();

  const hidden = isPlayback || readOnly;
  const mode = useTheme().palette.mode;

  // The slide listens to every key pressed inside it, and would type an Enter or
  // a Tab at its last cursor. This holds for the button and for the title row,
  // which is the next stop of Tab. Shortcuts such as Undo still reach the slide.
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = buttonRef.current;
    if (hidden || !button) return undefined;
    const keepKey = (event: KeyboardEvent) => {
      // The title inside the row handles its own keys.
      if (event.target !== event.currentTarget) return;
      const edits = ['Backspace', 'Delete', 'Enter'].includes(event.key);
      if (edits || (!event.ctrlKey && !event.metaKey)) event.stopPropagation();
    };
    const row =
      button.parentElement?.querySelector<HTMLElement>('.admonition-header');
    button.addEventListener('keydown', keepKey);
    row?.addEventListener('keydown', keepKey);
    return () => {
      button.removeEventListener('keydown', keepKey);
      row?.removeEventListener('keydown', keepKey);
    };
  }, [hidden]);

  if (hidden) return null;

  const chooseType = (type: string) => {
    setAnchor(null);
    if (type === mdastNode.name) return;
    // The latest step can be of a field that only loaded its text. Undo would go
    // back to that one first, so the block as it is now takes its place. In
    // another block this would add a step instead.
    if (parentEditor === rootEditor) {
      const markBlock = () => $getNodeByKey(lexicalNode.getKey())?.markDirty();
      parentEditor.update(markBlock, {
        discrete: true,
        tag: HISTORY_MERGE_TAG,
      });
    }
    // The fields passed their text to the stored block when the list took the focus.
    const stored = parentEditor.read(() => {
      const node = $getNodeByKey(lexicalNode.getKey());
      return $isDirectiveNode(node) ? node.getMdastNode() : undefined;
    });
    if (!stored) return;
    const attributes = stored.attributes;
    updateMdastNode({
      ...stored,
      name: type,
      ...(attributes?.['title'] === capitalizeFirstLetter(stored.name) && {
        attributes: { ...attributes, title: capitalizeFirstLetter(type) },
      }),
    });
  };

  return (
    <>
      <Tooltip title={`Callout type: ${capitalizeFirstLetter(mdastNode.name)}`}>
        <IconButton
          ref={buttonRef}
          aria-haspopup="menu"
          aria-expanded={Boolean(anchor)}
          onClick={(event) => setAnchor(event.currentTarget)}
          sx={calloutPicker.button}
        >
          <span aria-hidden />
        </IconButton>
      </Tooltip>
      <Menu
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { sx: calloutPicker.paper } }}
        MenuListProps={{
          'aria-label': 'Callout type',
          sx: calloutPicker.grid,
          onKeyDownCapture: navigateTiles,
        }}
      >
        {types.map((type) => {
          const { Icon, tint } = calloutKinds[type];
          const tone = calloutColors[mode][tint];
          const name = capitalizeFirstLetter(type);
          return (
            <MenuItem
              key={type}
              aria-label={name}
              selected={type === mdastNode.name}
              aria-current={type === mdastNode.name ? 'true' : undefined}
              onClick={() => chooseType(type)}
              sx={calloutTile(tone)}
            >
              <strong>
                <Icon size={calloutLayout.icon} color={tone.ink} aria-hidden />
                {name}
              </strong>
              {descriptions[type]}
            </MenuItem>
          );
        })}
      </Menu>
    </>
  );
}
