import { mergeRegister } from '@lexical/utils';
import { useCellValues, usePublisher } from '@mdxeditor/gurx';
import {
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  HISTORIC_TAG,
  REDO_COMMAND,
  UNDO_COMMAND,
} from 'lexical';
import React, { useEffect } from 'react';
import { Undo2, Redo2 } from 'lucide-react';

import { ToolButton } from '@rapid-cmi5/ui';
import { activeEditor$, rootEditor$ } from '@mdxeditor/editor';
import { historyCommandOf } from '../historyKeys';

/**
 * A toolbar component that lets the user undo and redo changes in the editor.
 * @group Toolbar Components
 */
export function UndoRedo() {
  const [activeEditor, slide] = useCellValues(activeEditor$, rootEditor$);
  const setActiveEditor = usePublisher(activeEditor$);
  const [canUndo, setCanUndo] = React.useState(false);
  const [canRedo, setCanRedo] = React.useState(false);

  useEffect(() => {
    if (!slide) {
      return;
    }

    // The commands of a field reach the slide too, and Undo can remove the field.
    return mergeRegister(
      slide.registerCommand<boolean>(
        CAN_UNDO_COMMAND,
        (payload) => {
          setCanUndo(payload);
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      slide.registerCommand<boolean>(
        CAN_REDO_COMMAND,
        (payload) => {
          setCanRedo(payload);
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    );
  }, [slide]);

  // Undo can remove the block with the cursor. The keys and the toolbar then
  // work on the slide, or the next press would reach nothing.
  useEffect(
    () =>
      slide?.registerUpdateListener(({ tags }) => {
        if (
          !tags.has(HISTORIC_TAG) ||
          !activeEditor ||
          activeEditor === slide ||
          activeEditor.getRootElement()?.isConnected
        )
          return;
        setActiveEditor(slide);
        if (document.activeElement === document.body) {
          slide.getRootElement()?.focus({ preventScroll: true });
        }
      }),
    [activeEditor, setActiveEditor, slide],
  );

  // After a save or a click on a button no text has the focus. The browser would
  // then change the last field by itself, which the history does not know.
  useEffect(() => {
    const pressKeys = (event: KeyboardEvent) => {
      const page = slide?.getRootElement();
      const command = event.defaultPrevented
        ? undefined
        : historyCommandOf(event);
      if (!command || !slide?.isEditable() || !page?.getClientRects().length)
        return;
      event.preventDefault();
      // Behind a dialog or a menu, or while a course is read, the slide stays.
      if (!page.closest('[aria-hidden="true"], [inert]'))
        activeEditor?.dispatchCommand(command, undefined);
    };
    document.addEventListener('keydown', pressKeys);
    return () => document.removeEventListener('keydown', pressKeys);
  }, [activeEditor, slide]);

  /** Leaves the cursor in the text, so that a click does what the keys do. */
  const keepCursor = (event: React.MouseEvent) => {
    if (activeEditor?.getRootElement() === document.activeElement) {
      event.preventDefault();
    }
  };

  return (
    <>
      <ToolButton
        Icon={Undo2}
        label="Undo"
        disabled={!canUndo}
        onMouseDown={keepCursor}
        onClick={() => activeEditor?.dispatchCommand(UNDO_COMMAND, undefined)}
      />
      <ToolButton
        Icon={Redo2}
        label="Redo"
        disabled={!canRedo}
        onMouseDown={keepCursor}
        onClick={() => activeEditor?.dispatchCommand(REDO_COMMAND, undefined)}
      />
    </>
  );
}
