import { $isDirectiveNode } from '@mdxeditor/editor';
import {
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $getRoot,
  EditorState,
  LexicalEditor,
  LexicalNode,
  getNearestEditorFromDOMNode,
} from 'lexical';
import type * as Mdast from 'mdast';
import type { ContainerDirective } from 'mdast-util-directive';
import { getFieldDrafts } from '../../../../forms/autoSave';

const following = new WeakSet<LexicalEditor>();

/** Says whether a field is taking over what Undo or Redo left in its block. */
export const isFollowing = (editor: LexicalEditor) => following.has(editor);

/** Shows what Undo or Redo left in the block, which counts as no typing. */
export function follow(editor: LexicalEditor, change: () => void) {
  following.add(editor);
  try {
    change();
  } finally {
    following.delete(editor);
  }
}

/** Says whether the state has the node with the key. */
export const holds = (state: EditorState, key: string) =>
  state.read(() => $getNodeByKey(key) !== null);

/**
 * Says whether text waits to be saved in a block of the field that does not stay
 * as it is.
 */
export function wouldLoseDraft(
  slide: LexicalEditor,
  field: LexicalEditor,
  stays: (key: string) => boolean,
) {
  const inner = Array.from(
    field
      .getRootElement()
      ?.querySelectorAll<HTMLElement>('[data-lexical-editor]') ?? [],
  );
  return getFieldDrafts(slide).some(({ key }) => {
    const [blockKey] = key.split(':');
    const element = inner.find((one) => {
      const editor = getNearestEditorFromDOMNode(one);
      return editor !== null && holds(editor.getEditorState(), blockKey);
    });
    // The state is read without its editor, because a read of the editor would
    // end an update that is still running.
    const ownKey = element
      ? field
          .getEditorState()
          .read(() => $getNearestNodeFromDOMNode(element)?.getKey(), {
            editor: field,
          })
      : blockKey;
    return (
      ownKey !== undefined &&
      holds(field.getEditorState(), ownKey) &&
      !stays(ownKey)
    );
  });
}

/**
 * Describes what the file holds of the content. The place and the data of a node
 * are objects that never reach the file, but attributes of the same names do.
 */
export const contentOf = (content: unknown) =>
  JSON.stringify(content, (key, value: unknown) =>
    (key === 'position' || key === 'data') && typeof value === 'object'
      ? undefined
      : value,
  );

interface SectionChange {
  /** The sections that stay as they are. */
  kept: Set<string>;
  /** The sections that the list no longer holds as they are, in its order. */
  old: string[];
  /**
   * The part of the list that changes, with the key of each section that is
   * only at another place now.
   */
  content: { section: ContainerDirective; key: string | undefined }[];
  /** The section after that part, or nothing at the end of the list. */
  after: string | undefined;
}

/**
 * Compares a list of sections with the content it takes over. The steps of the
 * list name its sections, and a field in them can hold text that waits, so those
 * that did not change stay. Gives nothing for a list that holds anything else.
 */
export function sectionChange(
  state: EditorState,
  next: Mdast.RootContent[],
): SectionChange | undefined {
  const sections = next.filter((node) => node.type === 'containerDirective');
  if (sections.length !== next.length) return undefined;
  return state.read(() => {
    const nodes = $getRoot().getChildren().filter($isDirectiveNode);
    if (nodes.length !== $getRoot().getChildrenSize()) return undefined;
    const now = nodes.map((node) => contentOf(node.getMdastNode()));
    const then = sections.map(contentOf);
    const shared = Math.min(now.length, then.length);
    let start = 0;
    while (start < shared && now[start] === then[start]) start++;
    let end = 0;
    while (
      end < shared - start &&
      now[now.length - 1 - end] === then[then.length - 1 - end]
    ) {
      end++;
    }
    const keys = nodes.map((node) => node.getKey());
    const old = keys.slice(start, keys.length - end);
    const content = sections
      .slice(start, sections.length - end)
      .map((section) => {
        const wanted = contentOf(section);
        const at = old.findIndex((key) => now[keys.indexOf(key)] === wanted);
        const [key] = at < 0 ? [] : old.splice(at, 1);
        return { section, key };
      });
    return {
      kept: new Set(keys.filter((key) => !old.includes(key))),
      old,
      content,
      after: keys[keys.length - end],
    };
  });
}

/**
 * Makes the change in the list. A section at another place moves there with its
 * field, because the steps of the field are about its own text. One that only got
 * new content stays when its field can show it. Another one opens again, which
 * locks its field.
 */
export function $changeSections(
  { old, content, after }: SectionChange,
  $add: (content: Mdast.RootContent[]) => void,
  canShow: (content: Mdast.RootContent[]) => boolean,
) {
  const nodes = old.map((key) => $getNodeByKey(key)).filter($isDirectiveNode);
  const changed = content
    .filter(({ key }) => key === undefined)
    .map(({ section }) => section);
  let placed: LexicalNode[] = nodes;
  if (
    nodes.length === changed.length &&
    changed.every((section) => canShow(section.children))
  ) {
    nodes.forEach((node, index) => node.setMdastNode(changed[index]));
    if (changed.length === content.length) return;
  } else {
    nodes.forEach((node) => node.remove());
    const size = $getRoot().getChildrenSize();
    $add(changed);
    placed = $getRoot().getChildren().slice(size);
  }
  const next = after === undefined ? null : $getNodeByKey(after);
  const order = content.map(({ key }) =>
    key === undefined ? placed.shift() : $getNodeByKey(key),
  );
  for (const node of order) {
    if (!node) continue;
    if (next) next.insertBefore(node);
    else $getRoot().append(node);
  }
}
