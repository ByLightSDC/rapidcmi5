import { $getNodeByKey, $getRoot, LexicalEditor, LexicalNode } from 'lexical';
import * as Mdast from 'mdast';
import {
  NESTED_EDITOR_UPDATED_COMMAND,
  exportVisitors$,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  rootEditor$,
  useCellValues,
} from '@mdxeditor/editor';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { exportLexicalTreeToMdast } from '../../util/exportMarkdownFromLexical';
import { isFollowing } from './followUndo';
import {
  FieldConnection,
  FieldEditContext,
  useFieldAttachment,
} from '../../../../forms/autoSave';

const removedReason = 'The block was removed before its change was saved.';
const notHeldReason = 'The block does not hold the saved change.';
const severalParagraphsReason =
  'This field holds one paragraph, so the later paragraphs were not saved.';

/** Says whether the block keeps its Markdown node, as directives and footnotes do. */
export const holdsMdast = (
  node: LexicalNode,
): node is LexicalNode & { getMdastNode: () => Mdast.Nodes } =>
  'getMdastNode' in node && typeof node.getMdastNode === 'function';

const isParagraph = (node: unknown): node is Mdast.Paragraph =>
  typeof node === 'object' &&
  node !== null &&
  'type' in node &&
  node.type === 'paragraph';

/**
 * Returns the content an inline field passes to its block for the given
 * paragraphs, or nothing when one paragraph cannot hold them.
 */
const inlineContent = (paragraphs: unknown): unknown[] | undefined => {
  if (!Array.isArray(paragraphs)) return undefined;
  if (paragraphs.length === 0) return [];
  const [first] = paragraphs;
  return paragraphs.length === 1 && isParagraph(first)
    ? first.children
    : undefined;
};

const singleParagraphEditors = new WeakSet<LexicalEditor>();

/**
 * Says whether the editor is a field that saves one paragraph only, such as the
 * title of a tip. A second paragraph in it would be lost.
 */
export const holdsOneParagraph = (editor: LexicalEditor) =>
  singleParagraphEditors.has(editor);

const sectionEditors = new WeakSet<LexicalEditor>();

/** Marks a field that keeps its Undo steps apart from those of the slide. */
export const markSection = (editor: LexicalEditor) =>
  sectionEditors.add(editor);

/** Says whether a field keeps its Undo steps apart from those of the slide. */
export const isSection = (editor: LexicalEditor) => sectionEditors.has(editor);

/**
 * Makes the text of a nested editor a field of its block, so that a capture
 * of the document passes it to the parent editor even while it has focus.
 * The draft holds every paragraph the author typed, and it is cleared only
 * once the block holds exactly what the field wrote.
 *
 * Wrap the nested editor's getUpdatedMdastNode with the returned track, so
 * that the field sees what it writes. getUpdatedMdastNode calls refuse with
 * the reason when the block cannot take the content, which a capture then
 * gives as its own. While the field still shows what it loaded, track also gets
 * that content as it is stored, and the block keeps it.
 * The returned draft gives the text of the field that still waits.
 * @param options.lexicalNode The block that holds the field
 * @param options.parentEditor The editor that holds the block
 * @param options.name Tells the fields of one block apart. Text without a
 * name is no field of its own, as the list of sections in a container.
 * @param options.block Whether the field holds blocks or a single paragraph
 * @param options.editor The nested editor
 * @param options.blockContent What the block keeps of the field's content,
 * when it keeps it in another form, as a table cell does
 */
export function useNestedFieldCapture<T extends Mdast.RootContent>(options: {
  lexicalNode: LexicalNode;
  parentEditor: LexicalEditor;
  name: string | undefined;
  block: boolean;
  getUpdatedMdastNode: (
    node: T,
    children: Mdast.RootContent[],
    refuse: (reason: string) => void,
  ) => T;
  editor: LexicalEditor;
  blockContent?: (content: unknown) => unknown;
}): {
  track: (
    node: T,
    children: Mdast.RootContent[],
    stored?: Mdast.RootContent[],
  ) => T;
  /** Returns the text that waits to be saved, or nothing when none does. */
  draft: () => unknown;
} {
  const {
    lexicalNode,
    parentEditor,
    name,
    block,
    editor,
    blockContent = (content: unknown) => content,
  } = options;
  const [rootEditor, exportVisitors, jsxComponentDescriptors, jsxIsAvailable] =
    useCellValues(
      rootEditor$,
      exportVisitors$,
      jsxComponentDescriptors$,
      jsxIsAvailable$,
    );

  const onFieldEdit = useContext(FieldEditContext);

  // The last node and content the field wrote, compared with the block later.
  const written = useRef<{
    node: Mdast.Nodes;
    content: Mdast.RootContent[];
    refused?: string;
  }>();
  const connection = useRef<FieldConnection>();
  const latestUpdate = useRef(options.getUpdatedMdastNode);
  useLayoutEffect(() => {
    latestUpdate.current = options.getUpdatedMdastNode;
  });

  // The block as the parent editor holds it while this field settles.
  const currentNode = useRef<Mdast.Nodes>();
  const track = useCallback(
    (
      node: T,
      children: Mdast.RootContent[],
      stored: Mdast.RootContent[] = children,
    ) => {
      let refused: string | undefined;
      const updated = latestUpdate.current(
        { ...node, ...currentNode.current },
        stored,
        (reason) => {
          refused = reason;
        },
      );
      written.current = { node: updated, content: children, refused };
      // The nested editor writes the node right after this returns.
      queueMicrotask(() => connection.current?.clean());
      return updated;
    },
    [],
  );

  // A field exists only under the editor of a document. The key stays the same
  // while an edit replaces the node object.
  const blockKey = rootEditor ? lexicalNode.getKey() : '';
  const field = useFieldAttachment(
    name === undefined ? null : rootEditor,
    rootEditor ? `${blockKey}:${name}` : '',
    (values) =>
      parentEditor.read(() => {
        const node = $getNodeByKey(blockKey);
        if (!node?.isAttached()) return removedReason;
        const expected = block ? values : inlineContent(values);
        if (expected === undefined) return severalParagraphsReason;
        const last = written.current;
        if (last?.refused) return last.refused;
        if (
          !last ||
          JSON.stringify(blockContent(last.content)) !==
            JSON.stringify(blockContent(expected)) ||
          !holdsMdast(node) ||
          JSON.stringify(node.getMdastNode()) !== JSON.stringify(last.node)
        ) {
          return notHeldReason;
        }
        return undefined;
      }),
    () => editor.getRootElement()?.getAttribute('aria-label') ?? undefined,
  );

  useEffect(() => {
    if (!block) singleParagraphEditors.add(editor);
    if (!field) return;

    const connected = field.connect(async () => {
      // A block inside this field passes its change on through the field, so
      // the text can be written already. Writing it again would add an Undo step.
      connected.clean();
      if (!field.pendingDraft()) return;
      // Another field can have written to the block since it was drawn.
      currentNode.current = parentEditor.read(() => {
        const node = $getNodeByKey(blockKey);
        return node && holdsMdast(node)
          ? structuredClone(node.getMdastNode())
          : undefined;
      });
      try {
        // Both nested editors pass their text to the block on this command.
        editor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
      } finally {
        currentNode.current = undefined;
      }
      connected.written();
    });
    connection.current = connected;

    const readParagraphs = () =>
      editor.getEditorState().read(() => {
        const mdast = exportLexicalTreeToMdast({
          root: $getRoot(),
          visitors: exportVisitors,
          jsxComponentDescriptors,
          jsxIsAvailable,
          addImportStatements: false,
        });
        // The export returns the root, which its type does not name.
        const paragraphs: Mdast.RootContent[] =
          'children' in mdast ? mdast.children : [];
        return paragraphs;
      });

    const unregister = editor.registerUpdateListener(
      ({ dirtyElements, dirtyLeaves, prevEditorState }) => {
        // The first update loads the content, and a moved cursor changes nothing.
        if (
          prevEditorState.isEmpty() ||
          (dirtyElements.size === 0 && dirtyLeaves.size === 0)
        ) {
          return;
        }
        if (isFollowing(editor)) {
          if (!field.pendingDraft()) return;
          const node = parentEditor
            .getEditorState()
            .read(() => $getNodeByKey(blockKey));
          if (!node || !holdsMdast(node)) return;
          // The waiting text gives way to the text of the block, which holds it.
          const content = readParagraphs();
          connected.change(content);
          written.current = { node: node.getMdastNode(), content };
          // The check of the block would end an update that is still running.
          queueMicrotask(() => connected.clean());
          return;
        }
        const content = readParagraphs();
        connected.change(content);
        // The slide gets typed text later, but the author can save it already.
        // A block that opens can change the field too, which is no edit.
        const hasCursor = editor
          .getRootElement()
          ?.contains(document.activeElement);
        if (hasCursor && (block || inlineContent(content))) onFieldEdit?.();
      },
    );
    return () => {
      unregister();
      connection.current = undefined;
      connected.disconnect();
    };
  }, [
    editor,
    block,
    field,
    exportVisitors,
    jsxComponentDescriptors,
    jsxIsAvailable,
    blockKey,
    parentEditor,
    onFieldEdit,
  ]);

  const draft = useCallback(() => field?.pendingDraft()?.values, [field]);
  return { track, draft };
}
