import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useCellValue, usePublisher } from '@mdxeditor/gurx';
import {
  activeEditor$,
  rootEditor$,
  applyListType$,
  convertSelectionToNode$,
} from '@mdxeditor/editor';
import type { HistoryState } from '@lexical/react/LexicalHistoryPlugin';
import { $createQuoteNode } from '@lexical/rich-text';
import {
  $createParagraphNode,
  $getNodeByKey,
  $createRangeSelectionFromDom,
  $isParagraphNode,
  COMMAND_PRIORITY_HIGH,
  getNearestEditorFromDOMNode,
  KEY_DOWN_COMMAND,
  type LexicalEditor,
} from 'lexical';
import {
  ChevronDown,
  Heading,
  LayoutPanelTop,
  Library,
  List,
  ListOrdered,
  Pilcrow,
  Plus,
  Quote,
} from 'lucide-react';

import {
  $createTocHeadingNode,
  controlSizes,
  SearchPopover,
  githubSlugger$,
  slideHistory$,
  ToolbarButton,
} from '@rapid-cmi5/ui';
import { drawerMode$, DRAWER_TYPE, blockShowSeq$ } from './drawers';
import { insertAtCursor } from './InsertList';
import {
  findEntries,
  useInsertEntries,
  type InsertEntry,
  type InsertBlock,
} from './insertEntries';
import { useInsertLayoutBox } from './InsertLayoutBox';

import {
  OPEN_INSERT_AFTER,
  startWriting,
  type BlockPosition,
} from '../../editors/insertAfter';

type Anchor =
  | BlockPosition
  | { button: HTMLElement }
  | { button: HTMLElement; editor: LexicalEditor; paragraph: string };

function $emptyParagraph(editor: LexicalEditor) {
  const page = editor.getRootElement()?.ownerDocument.getSelection();
  if (!page?.isCollapsed || !page.rangeCount) return null;
  const selection = $createRangeSelectionFromDom(page, editor);
  if (!selection) return null;
  const node = selection.anchor.getNode();
  const paragraph = $isParagraphNode(node) ? node : node.getParent();
  return $isParagraphNode(paragraph) && paragraph.isEmpty() ? paragraph : null;
}

function useBasicEntries(): InsertEntry[] {
  const convert = usePublisher(convertSelectionToNode$);
  const list = usePublisher(applyListType$);
  const basic = { group: 'Basic', description: '' } as const;
  return [
    {
      ...basic,
      id: 'paragraph',
      name: 'Text',
      Icon: Pilcrow,
      insert: () => convert($createParagraphNode),
    },
    {
      ...basic,
      id: 'heading',
      name: 'Heading',
      Icon: Heading,
      insert: () =>
        convert(() => $createTocHeadingNode('h2', githubSlugger$.slug(''))),
    },
    {
      ...basic,
      id: 'bullets',
      name: 'Bulleted list',
      Icon: List,
      insert: () => list('bullet'),
    },
    {
      ...basic,
      id: 'numbered',
      name: 'Numbered list',
      Icon: ListOrdered,
      insert: () => list('number'),
    },
    {
      ...basic,
      id: 'blockquote',
      name: 'Block quote',
      Icon: Quote,
      insert: () => convert($createQuoteNode),
    },
  ];
}

const commands: Record<string, string> = {
  numbered: 'steps',
  steps: 'walkthrough',
  callouts: 'callout',
  'activity-quiz': 'quiz',
  'activity-ctf': 'ctf',
  'activity-codeRunner': 'runner',
  'activity-scenario': 'lab',
};

/** The first editable field belongs to a child editor in a layout or a callout. */
function insertFromLine(
  editor: LexicalEditor,
  entry: InsertBlock,
  trigger: HTMLElement | null,
) {
  const root = editor.getRootElement();
  if (
    !root ||
    (entry.group !== 'Callouts' &&
      entry.group !== 'Layout' &&
      entry.id !== 'code')
  ) {
    insertAtCursor(editor, entry, trigger);
    return;
  }
  const before = new Set(Array.from(root.children));
  insertAtCursor(editor, entry, trigger);
  // Wait for the new decorator and its nested editors to mount.
  let opened = false;
  const focusField = (frames: number) => {
    const block = Array.from(root.children).find(
      (element) =>
        !before.has(element) && element.hasAttribute('data-lexical-decorator'),
    );
    const active = document.activeElement;
    if (
      active !== document.body &&
      active !== root &&
      active !== trigger &&
      !block?.contains(active)
    )
      return;
    if (!opened && (entry.group === 'Callouts' || entry.id === 'accordion')) {
      // A new callout applies its initial collapsed state after mounting.
      const summary = block?.querySelector<HTMLElement>(
        '.MuiAccordionSummary-root',
      );
      if (summary?.getAttribute('aria-expanded') === 'false') {
        opened = true;
        summary.click();
      }
      if (frames > 0) {
        requestAnimationFrame(() => focusField(frames - 1));
        return;
      }
    }
    const field = Array.from(
      block?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [],
    ).find(
      (element) =>
        !element.closest('[aria-expanded]') &&
        !element.querySelector('[contenteditable="true"]') &&
        element.getClientRects().length > 0,
    );
    if (field) {
      const child = getNearestEditorFromDOMNode(field);
      if (child?.getRootElement() === field)
        child.focus(undefined, {
          // A box holds the line of the author, who goes on at its end.
          defaultSelection: entry.id === 'layoutbox' ? 'rootEnd' : 'rootStart',
        });
      else field.focus();
    } else if (frames > 0) requestAnimationFrame(() => focusField(frames - 1));
  };
  requestAnimationFrame(() => focusField(6));
}

/**
 * Makes the empty line for a block that follows at once. The step of the block
 * then starts at what the slide showed before the line, so both go with one Undo.
 */
function makeRoom(
  slide: LexicalEditor,
  after: string | null,
  history: HistoryState,
) {
  const before = { editor: slide, editorState: slide.getEditorState() };
  const steps = history.undoStack.length;
  if (!startWriting(slide, after)) return false;
  const stop = slide.registerUpdateListener(
    ({ dirtyElements, dirtyLeaves }) => {
      if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
      stop();
      if (history.undoStack.length > steps)
        history.undoStack.splice(steps, Infinity, before);
    },
  );
  return true;
}

/**
 * Inserts the entry after a block of the slide. An entry with a dialog gets its
 * line once the author has confirmed the dialog.
 */
function insertAfter(
  slide: LexicalEditor,
  after: string | null,
  entry: InsertBlock,
  trigger: HTMLElement | null,
  history: HistoryState,
) {
  if (entry.opens === 'dialog') {
    const insert = () => entry.insert(() => makeRoom(slide, after, history));
    insertAtCursor(slide, { ...entry, insert }, trigger);
  } else if (
    // The library stays open, so its line is an edit of its own.
    entry.opens === 'panel'
      ? startWriting(slide, after)
      : makeRoom(slide, after, history)
  ) {
    insertFromLine(slide, entry, trigger);
  }
}

export function InsertBlockMenu({ compact = false }: { compact?: boolean }) {
  const editor = useCellValue(activeEditor$);
  const slide = useCellValue(rootEditor$);
  const history = useCellValue(slideHistory$);
  const setActiveEditor = usePublisher(activeEditor$);
  const [anchor, setAnchor] = useState<Anchor | null>(null);

  useEffect(
    () =>
      slide?.registerCommand(
        OPEN_INSERT_AFTER,
        (position) => {
          if (!slide.isEditable()) return false;
          // The cursor can be in a field, and the block goes beside it.
          setActiveEditor(slide);
          setAnchor(position);
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
    [setActiveEditor, slide],
  );

  const typed = useRef('');
  const trigger = useRef<HTMLButtonElement>(null);
  const changeDrawer = usePublisher(drawerMode$);
  const publishShowSeq = usePublisher(blockShowSeq$);
  const showSeq = useCellValue(blockShowSeq$);
  const basic = useBasicEntries();
  const { entries, forms, tabRefusal } = useInsertEntries();
  const insertLayoutBox = useInsertLayoutBox();
  const layout: InsertEntry = {
    id: 'layoutbox',
    refusal: tabRefusal,
    name: 'Layout Box',
    group: 'Layout',
    description: 'Wrap the selected text or current block.',
    Icon: LayoutPanelTop,
    insert: insertLayoutBox,
  };
  const library: InsertEntry = {
    id: 'library',
    name: 'Block Library',
    group: 'Library',
    description: 'Search all blocks in a side panel.',
    Icon: Library,
    opens: 'panel',
    insert: () => {
      changeDrawer(DRAWER_TYPE.BLOCK);
      publishShowSeq(showSeq + 1);
    },
  };
  const choices = [
    ...basic,
    ...entries.flatMap((entry) =>
      entry.id === 'columns' ? [entry, layout] : [entry],
    ),
    library,
  ].map((entry) => ({
    ...entry,
    command: commands[entry.id] ?? entry.id.replace(/^callout-/, ''),
  }));

  useEffect(() => {
    // A nested editor can receive a slash before the toolbar has rendered
    // for it. Its key reaches the slide with the originating editor.
    return slide?.registerCommand(
      KEY_DOWN_COMMAND,
      (event, source) => {
        if (
          event.key !== '/' ||
          event.isComposing ||
          event.ctrlKey ||
          event.altKey ||
          event.metaKey ||
          event.target !== source.getRootElement() ||
          !source.isEditable()
        )
          return false;
        const paragraph = source
          .getEditorState()
          .read(() => $emptyParagraph(source), { editor: source });
        if (!paragraph) return false;
        const button = source.getElementByKey(paragraph.getKey());
        if (!button || button.closest('td, th')) return false;
        typed.current = '';
        event.preventDefault();
        setActiveEditor(source);
        setAnchor({
          button,
          editor: source,
          paragraph: paragraph.getKey(),
        });
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );
  }, [slide, setActiveEditor]);

  const dismiss = () => {
    // An open list takes the focus back, so it closes before the focus moves.
    flushSync(() => setAnchor(null));
    if (anchor && 'editor' in anchor && anchor.editor === editor) {
      const text = '/' + typed.current;
      editor.update(() => {
        const paragraph = $getNodeByKey(anchor.paragraph);
        if ($isParagraphNode(paragraph) && paragraph.isEmpty()) {
          paragraph.selectEnd().insertText(text);
        }
      });
      editor.focus();
    } else if (anchor && 'after' in anchor) {
      if (anchor.returnFocus) anchor.returnFocus();
      else anchor.button.focus({ preventScroll: true });
    } else trigger.current?.focus();
  };

  return (
    <>
      <ToolbarButton
        ref={trigger}
        Icon={Plus}
        label="Insert"
        iconOnly={compact}
        emphasized
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        onClick={(event) => setAnchor({ button: event.currentTarget })}
      >
        Insert <ChevronDown size={controlSizes.smallIcon} />
      </ToolbarButton>
      <SearchPopover
        label="Search blocks"
        belowAnchor={Boolean(
          anchor && !('editor' in anchor) && !('after' in anchor),
        )}
        anchorEl={anchor?.button ?? null}
        onQueryChange={(query) => {
          typed.current = query;
        }}
        onDismiss={dismiss}
        onClose={() => setAnchor(null)}
        emptyText="No matching blocks"
        groups={(query) => {
          const rows = findEntries(choices, query);
          const exact = rows.findIndex(
            (row) => row.command === query.trim().toLowerCase(),
          );
          if (exact > 0) rows.unshift(...rows.splice(exact, 1));
          return [...new Set(rows.map((entry) => entry.group))].map(
            (group) => ({
              label: group,
              items: rows
                .filter((entry) => entry.group === group)
                .map((entry) => ({
                  id: entry.id,
                  label: entry.name,
                  Icon: entry.Icon,
                  shortcut: entry.command && '/' + entry.command,
                  ...('search' in entry
                    ? { search: entry.search }
                    : {
                        disabledReason: entry.refusal,
                        onSelect: () => {
                          if (anchor && 'after' in anchor) {
                            if (slide)
                              insertAfter(
                                slide,
                                anchor.after,
                                entry,
                                trigger.current,
                                history,
                              );
                            return;
                          }
                          const line =
                            anchor && 'editor' in anchor ? anchor : null;
                          const target = line?.editor ?? editor;
                          // A nested layout leaves Undo with the field that received it.
                          // A new callout needs to open so its body can take focus.
                          if (
                            target &&
                            (target === slide
                              ? line
                              : entry.group === 'Callouts' ||
                                (line && entry.id === 'code'))
                          ) {
                            insertFromLine(target, entry, trigger.current);
                          } else insertAtCursor(target, entry, trigger.current);
                        },
                      }),
                })),
            }),
          );
        }}
      />
      {forms}
    </>
  );
}
