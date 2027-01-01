import { useContext, useEffect, useRef, useState } from 'react';
import { Paper, Popper, Stack, useTheme } from '@mui/material';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $createRangeSelectionFromDom,
  type LexicalEditor,
  $isTextNode,
  getNearestEditorFromDOMNode,
} from 'lexical';
import { useEditorPreferences } from '../../../../app/useEditorPreferences';
import { SlideCoveredContext } from '../../editors/CourseReadLock';
import { BoldItalicUnderlineToggles } from './BoldItalicUnderlineToggles';
import { HighlightSplitButton } from './HighlightSplitButton';
import { InsertLink } from './InsertLink';

function $canFormat(editor: LexicalEditor, range: Selection) {
  // A double click can finish in the DOM before Lexical receives the new range.
  const selection = $createRangeSelectionFromDom(range, editor);
  if (!selection || selection.isCollapsed()) return false;
  const text = selection.getTextContent();
  const block = selection.anchor.getNode().getTopLevelElement();
  return Boolean(
    text.trim() &&
      block &&
      block.is(selection.focus.getNode().getTopLevelElement()) &&
      block.getTextContent() !== text &&
      selection
        .getNodes()
        .every((node) => !$isTextNode(node) || !node.hasFormat('code')),
  );
}

type Target = { range: Range; pane: Element };

/** Show the same commands as the main row without moving focus from the selected text. */
export function SelectionTools() {
  const [editor] = useLexicalComposerContext();
  const { formattingOnSelection } = useEditorPreferences();
  const isCovered = useContext(SlideCoveredContext);
  const [target, setTarget] = useState<Target | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const theme = useTheme();

  useEffect(() => {
    if (!formattingOnSelection) {
      setTarget(null);
      return;
    }
    let frame: number | undefined;
    const close = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      setTarget(null);
    };
    const show = () => {
      frame = undefined;
      const root = editor.getRootElement();
      const pane = root?.closest('.mdxeditor');
      const selection = document.getSelection();
      if (
        !pane ||
        !root ||
        document.activeElement !== root ||
        !selection?.rangeCount ||
        selection.isCollapsed ||
        !root.contains(selection.anchorNode) ||
        !root.contains(selection.focusNode) ||
        getNearestEditorFromDOMNode(selection.anchorNode) !== editor ||
        !editor.isEditable() ||
        editor.isComposing() ||
        !editor.read(() => $canFormat(editor, selection))
      )
        return close();
      const range = selection.getRangeAt(0);
      setTarget({ range: range.cloneRange(), pane });
    };
    const inside = (event: Event) =>
      event.target instanceof Node && bar.current?.contains(event.target);
    const dismiss = (event: Event) => {
      if (!inside(event)) close();
    };
    // Wait for the browser to settle the range after the release.
    const afterSelection = () => {
      // A release in another field must leave Escape for that field.
      if (
        frame === undefined &&
        document.activeElement === editor.getRootElement()
      )
        frame = requestAnimationFrame(show);
    };
    const release = (event: PointerEvent) => {
      if (!inside(event) && event.button === 0 && !event.shiftKey)
        afterSelection();
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && (bar.current || frame !== undefined)) {
        event.preventDefault();
        event.stopPropagation();
        if (inside(event)) editor.focus();
        close();
      } else if (inside(event) || event.key === 'Alt') {
        return;
      } else if (event.altKey && event.key === 'F10' && bar.current) {
        event.preventDefault();
        bar.current.querySelector('button')?.focus();
      } else close();
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.key === 'Shift' && !event.isComposing) afterSelection();
    };
    const listeners = new AbortController();
    const options = { signal: listeners.signal, capture: true };
    document.addEventListener('pointerdown', dismiss, options);
    document.addEventListener('pointerup', release, options);
    document.addEventListener('keydown', keyDown, options);
    document.addEventListener('keyup', keyUp, options);
    document.addEventListener('focusin', dismiss, options);
    document.addEventListener('compositionstart', close, options);
    document.addEventListener('beforeinput', close, options);
    return () => {
      listeners.abort();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [editor, formattingOnSelection]);

  if (!formattingOnSelection || isCovered || !target) return null;
  const { pane, range } = target;
  // Formatting can replace the text node that held the start of the selection.
  const selectionRect = () => {
    const selection = document.getSelection();
    if (
      selection?.rangeCount &&
      !selection.isCollapsed &&
      pane.contains(selection.anchorNode)
    )
      return selection.getRangeAt(0).getBoundingClientRect();
    return range.getBoundingClientRect();
  };
  return (
    <Popper
      open
      role="presentation"
      placement="top"
      anchorEl={{
        getBoundingClientRect: selectionRect,
        contextElement: pane,
      }}
      modifiers={[
        {
          name: 'offset',
          options: { offset: [0, parseFloat(theme.spacing(1))] },
        },
        {
          name: 'flip',
          options: { boundary: pane, fallbackPlacements: ['bottom'] },
        },
        {
          name: 'preventOverflow',
          options: {
            boundary: pane,
            tether: false,
            padding: parseFloat(theme.spacing(0.5)),
          },
        },
        {
          name: 'keepSelectionVisible',
          enabled: true,
          phase: 'afterWrite',
          fn: () => {
            const element = bar.current;
            if (!element) return;
            const rect = element.getBoundingClientRect();
            const bounds = pane.getBoundingClientRect();
            const line = selectionRect();
            if (
              rect.left < bounds.left ||
              rect.right > bounds.right ||
              rect.top < Math.max(0, bounds.top) ||
              rect.bottom > Math.min(window.innerHeight, bounds.bottom) ||
              line.bottom < bounds.top ||
              line.top > bounds.bottom ||
              (rect.top < line.bottom && rect.bottom > line.top)
            ) {
              setTarget(null);
            }
          },
        },
      ]}
    >
      <Paper
        ref={bar}
        role="toolbar"
        aria-label="Format selection"
        onMouseDown={(event) => event.preventDefault()}
        elevation={4}
        sx={{ p: 0.5 }}
      >
        <Stack direction="row">
          <BoldItalicUnderlineToggles />
          <HighlightSplitButton single />
          <InsertLink />
          <BoldItalicUnderlineToggles codeOnly />
        </Stack>
      </Paper>
    </Popper>
  );
}
