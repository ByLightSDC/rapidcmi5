import {
  $isDirectiveNode,
  activeEditor$,
  DirectiveEditorProps,
  readOnly$,
  rootEditor$,
  useCellValues,
  useMdastNodeUpdater,
  useRealm,
} from '@mdxeditor/editor';
import {
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
} from '@mui/material';
import { $getNodeByKey, CAN_UNDO_COMMAND, HISTORY_MERGE_TAG } from 'lexical';
import { useEffect, useRef, useState } from 'react';
import {
  admonitionLabels,
  AdmonitionTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import { capitalizeFirstLetter } from '../../../utility/string';
import { getAdmonitionIcon } from '../../markdown/components/AdmonitionStyles';
import { editorInPlayback$ } from '../state/vars';

/**
 * Lets the author choose another type for a callout. The button lies over the
 * icon in the title row and draws it again, because a screen reader does not reach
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
  const realm = useRealm();

  const hidden = isPlayback || readOnly;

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
    updateMdastNode({ ...stored, name: type });
    // The toolbar sends Undo to the active editor. In another block the step is
    // in the history of the editor that holds the callout.
    if (parentEditor !== rootEditor) {
      realm.getValue(activeEditor$)?.dispatchCommand(CAN_UNDO_COMMAND, true);
      realm.pub(activeEditor$, parentEditor);
    }
  };

  return (
    <>
      <Tooltip title={`Callout type: ${capitalizeFirstLetter(mdastNode.name)}`}>
        <IconButton
          ref={buttonRef}
          aria-haspopup="menu"
          aria-expanded={Boolean(anchor)}
          onClick={(event) => setAnchor(event.currentTarget)}
          sx={{
            position: 'absolute',
            // The icon is 24 pixels wide, so the button surrounds it by 6.
            top: '11px',
            left: '13px',
            width: '36px',
            height: '36px',
            // The title row is at 100.
            zIndex: 101,
          }}
        >
          {getAdmonitionIcon(mdastNode.name as AdmonitionTypeEnum)}
        </IconButton>
      </Tooltip>
      <Menu
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        MenuListProps={{ 'aria-label': 'Callout type' }}
      >
        {admonitionLabels.map((type) => (
          <MenuItem
            key={type}
            selected={type === mdastNode.name}
            aria-current={type === mdastNode.name ? 'true' : undefined}
            onClick={() => chooseType(type)}
          >
            <ListItemIcon>
              {getAdmonitionIcon(type as AdmonitionTypeEnum)}
            </ListItemIcon>
            <ListItemText>{capitalizeFirstLetter(type)}</ListItemText>
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
