import {
  $createDirectiveNode,
  $isDirectiveNode,
  DirectiveEditorProps,
  markdown$,
  NESTED_EDITOR_UPDATED_COMMAND,
  rootEditor$,
  useRealm,
} from '@mdxeditor/editor';
import { $getNodeByKey, HISTORY_PUSH_TAG, LexicalEditor } from 'lexical';
import type { ContainerDirective } from 'mdast-util-directive';
import { gfmFootnoteToMarkdown } from 'mdast-util-gfm-footnote';
import { useCallback, useEffect, useRef, useState } from 'react';
import { captureFields } from '../../../../forms/autoSave';
import { convertMdastToMarkdown } from '../../util/conversion';

export type Block = Pick<DirectiveEditorProps, 'lexicalNode' | 'parentEditor'>;

export type Sections = ContainerDirective['children'];

/** Tells a section from other content that the source of a slide can put between sections. */
export const isSection = (item: Sections[number], name: string) =>
  (item.type === 'containerDirective' || item.type === 'leafDirective') &&
  item.name === name;

/** What gets the focus after a change. The name opens in its window. */
export type SectionFocus = 'back' | 'forward' | 'rename' | 'name' | 'section';

/** The stored block from before a removal, and the texts right after it. */
interface Removal {
  block: ContainerDirective;
  /** The sections that were open then. */
  open: number[];
  /** The number of the section that was removed. */
  removed: number;
  /** The number of the section that offers to put it back. */
  offeredAt: number;
  blockText: string;
  slideText?: string;
}

interface BlockView {
  /** The numbers of the open sections. The one opened last is at the end. */
  open: number[];
  focus?: { section: number; target: SectionFocus };
  removal?: Removal;
}

/**
 * A change of the sections replaces the block, so its component starts anew.
 * This keeps what the new one shows, by the key of the block in its editor.
 */
const views = new WeakMap<LexicalEditor, Map<string, BlockView>>();

const viewOf = ({ lexicalNode, parentEditor }: Block) =>
  views.get(parentEditor)?.get(lexicalNode.getKey());

function setView(editor: LexicalEditor, key: string, view: BlockView) {
  const blocks = views.get(editor) ?? new Map<string, BlockView>();
  views.set(editor, blocks.set(key, view));
}

function forgetRemoval(block: Block) {
  const view = viewOf(block);
  if (view) view.removal = undefined;
}

/** Returns what a change wants to get the focus in a section of the block it replaced, once. */
export function takeSectionFocus(
  block: Block,
  section: number,
): SectionFocus | undefined {
  const view = viewOf(block);
  if (view?.focus?.section !== section) return undefined;
  const { target } = view.focus;
  view.focus = undefined;
  return target;
}

/** Keeps the numbers of the open sections, also when the block is replaced. */
export function useOpenSections(
  { lexicalNode, parentEditor }: Block,
  initial: number[] = [],
): [number[], (sections: number[]) => void] {
  const [open, setOpen] = useState(
    () => viewOf({ lexicalNode, parentEditor })?.open ?? initial,
  );
  const openSections = useCallback(
    (sections: number[]) => {
      const view = viewOf({ lexicalNode, parentEditor });
      setView(parentEditor, lexicalNode.getKey(), { ...view, open: sections });
      setOpen(sections);
    },
    [lexicalNode, parentEditor],
  );
  return [open, openSections];
}

/** The same for a block that shows one section at a time. */
export function useOpenSection(
  block: Block,
): [number, (section: number) => void] {
  const [open, openSections] = useOpenSections(block);
  const openSection = useCallback(
    (section: number) => openSections([section]),
    [openSections],
  );
  return [open.at(-1) ?? 0, openSection];
}

/** Writes a block as the slide does. It throws when the block cannot be saved. */
const write = (block: ContainerDirective) =>
  convertMdastToMarkdown(block, [gfmFootnoteToMarkdown()]);

const attributesOf = (block: ContainerDirective) =>
  JSON.stringify(
    block.children.map((section) =>
      'attributes' in section ? section.attributes : null,
    ),
  );

function readBlock({ lexicalNode, parentEditor }: Block) {
  const key = lexicalNode.getKey();
  const block = parentEditor.getEditorState().read(() => {
    const node = $getNodeByKey(key);
    return $isDirectiveNode(node) ? node.getMdastNode() : undefined;
  });
  if (block?.type !== 'containerDirective') {
    throw new Error('The block is no longer on the slide.');
  }
  return block;
}

/** Puts a block in the place of another one, so that all its fields load again. */
function replaceBlock(
  { lexicalNode, parentEditor }: Block,
  block: ContainerDirective,
  view: BlockView,
) {
  const key = lexicalNode.getKey();
  // Removing a field with the focus makes it save itself in the middle of this
  // update, which breaks the editor that holds the block.
  const focused = document.activeElement;
  if (
    focused instanceof HTMLElement &&
    parentEditor.getElementByKey(key)?.contains(focused)
  ) {
    focused.blur();
  }
  parentEditor.update(
    () => {
      const node = $createDirectiveNode(block);
      setView(parentEditor, node.getKey(), view);
      $getNodeByKey(key)?.replace(node);
    },
    { discrete: true, tag: HISTORY_PUSH_TAG },
  );
  // A block inside a layout box or grid reaches the slide only after this command.
  parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
}

/** Capture the open fields before replacing a block and its nested editors. */
function useSavedFields({ lexicalNode, parentEditor }: Block) {
  const realm = useRealm();
  const isMounted = useRef(false);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  return useCallback(
    async (apply: (block: Block, current: ContainerDirective) => void) => {
      try {
        const block = { lexicalNode, parentEditor };
        const before = attributesOf(readBlock(block));
        const rootEditor = realm.getValue(rootEditor$);
        // A field that closed with unsaved text would refuse every change.
        if (rootEditor) await captureFields(rootEditor, { openOnly: true });
        // The author can have left the slide meanwhile.
        if (!isMounted.current) return undefined;
        const current = readBlock(block);
        if (attributesOf(current) !== before) {
          throw new Error('The block changed in the meantime.');
        }
        apply(block, current);
        return undefined;
      } catch (error) {
        return error instanceof Error ? error : new Error(String(error));
      }
    },
    [lexicalNode, parentEditor, realm],
  );
}

export function useReplaceBlock(block: Block) {
  const saveFieldsThen = useSavedFields(block);
  return (change: (current: ContainerDirective) => ContainerDirective) =>
    saveFieldsThen((target, current) => {
      const next = change(current);
      write(next);
      replaceBlock(target, next, { open: [] });
    });
}

/** The new sections, the number of the one to open and what gets the focus. */
export interface SectionChange {
  sections: Sections;
  open: number;
  focus: SectionFocus;
}

/**
 * Changes the sections of a block, such as its tabs. A change first saves the
 * waiting fields of the slide and then replaces the block. A second one that
 * started meanwhile finds that block gone and does nothing.
 * @param section The number of the section whose buttons make the changes
 * @returns changeSections, and putBack while the last change removed a section
 * and nothing on the slide has changed since. Both return why they changed
 * nothing.
 */
export function useSections(
  { lexicalNode, parentEditor }: Block,
  section: number,
): {
  changeSections: (
    change: (sections: Sections) => SectionChange,
  ) => Promise<Error | undefined>;
  putBack?: () => Promise<Error | undefined>;
} {
  const realm = useRealm();
  const [removal, setRemoval] = useState(() => {
    const last = viewOf({ lexicalNode, parentEditor })?.removal;
    return last?.offeredAt === section ? last : undefined;
  });
  const saveFieldsThen = useSavedFields({ lexicalNode, parentEditor });

  useEffect(() => {
    if (!removal) return undefined;
    const forget = () => {
      forgetRemoval({ lexicalNode, parentEditor });
      setRemoval(undefined);
    };
    // The slide gets the text of a field only when the author leaves it.
    const slide = realm.getValue(rootEditor$)?.getRootElement();
    slide?.addEventListener('beforeinput', forget);
    const unsubscribe = realm.sub(markdown$, (text) => {
      // The removal itself also reaches the slide while this block appears.
      if (removal.slideText !== undefined && text !== removal.slideText) {
        forget();
      }
    });
    return () => {
      slide?.removeEventListener('beforeinput', forget);
      unsubscribe();
    };
  }, [lexicalNode, parentEditor, realm, removal]);

  const changeSections = useCallback(
    (change: (sections: Sections) => SectionChange) =>
      saveFieldsThen((block, current) => {
        const before = structuredClone(current.children);
        const { sections, open, focus } = change([...before]);
        const changed: ContainerDirective = { ...current, children: sections };
        // Check that the block can be saved before changing the slide.
        const blockText = write(changed);
        const wasOpen =
          viewOf(block)?.open ?? (current.name === 'accordion' ? [0] : []);
        const removed = before.findIndex((item) => !sections.includes(item));
        const removal: Removal | undefined =
          removed < 0
            ? undefined
            : {
                block: current,
                open: wasOpen,
                removed,
                offeredAt: open,
                blockText,
              };
        // The other open sections can have new numbers now.
        const stillOpen = wasOpen
          .map((number) => sections.indexOf(before[number]))
          .filter((number) => number >= 0 && number !== open);
        forgetRemoval(block);
        replaceBlock(block, changed, {
          open: [...stillOpen, open],
          focus: { section: open, target: focus },
          removal,
        });
        if (removal) removal.slideText = realm.getValue(markdown$);
      }),
    [realm, saveFieldsThen],
  );

  const putBack = useCallback(
    () =>
      saveFieldsThen((block, current) => {
        // Saving the fields can have changed the slide and ended the offer.
        const offer = viewOf(block)?.removal;
        forgetRemoval(block);
        if (!offer || write(current) !== offer.blockText) {
          setRemoval(undefined);
          throw new Error('The block changed after the section was removed.');
        }
        replaceBlock(block, offer.block, {
          open: offer.open,
          focus: { section: offer.removed, target: 'section' },
        });
      }),
    [saveFieldsThen],
  );

  return { changeSections, putBack: removal && putBack };
}
