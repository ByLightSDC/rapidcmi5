import {
  $getRoot,
  $onUpdate,
  BLUR_COMMAND,
  FOCUS_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_EDITOR,
  COMMAND_PRIORITY_HIGH,
  KEY_BACKSPACE_COMMAND,
  SELECTION_CHANGE_COMMAND,
  createEditor,
  COMMAND_PRIORITY_LOW,
  KEY_DELETE_COMMAND,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  EditorState,
} from 'lexical';
import * as Mdast from 'mdast';

import styles from './styles.module.css';
import {
  NESTED_EDITOR_UPDATED_COMMAND,
  codeBlockEditorDescriptors$,
  directiveDescriptors$,
  editorInFocus$,
  exportVisitors$,
  importVisitors$,
  isPartOftheEditorUI,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  lexicalTheme$,
  nestedEditorChildren$,
  rootEditor$,
  useLexicalNodeRemove,
  useMdastNodeUpdater,
  useNestedEditorContext,
  usedLexicalNodes$,
} from '@mdxeditor/editor';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { LexicalNestedComposer } from '@lexical/react/LexicalNestedComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import classNames from 'classnames';
import { mergeRegister } from '@lexical/utils';
import { useCellValues, usePublisher, useRealm } from '@mdxeditor/gurx';
import { exportLexicalTreeToMdast } from '../../util/exportMarkdownFromLexical';
import { importMdastTreeToLexical } from '../../util/importMarkdownToLexical';
import { RC5SharedHistoryPlugin } from '../history/RC5SharedHistoryPlugin';
import { SlideHistoryPlugin } from '../history/SlideHistoryPlugin';
import { useEffect, useRef, useState } from 'react';
import { markSection, useNestedFieldCapture } from './useNestedFieldCapture';

const isElement = (node: Mdast.Nodes) =>
  node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement';

/** Whether a video or audio with something inside is anywhere in the content. */
const hasMediaContent = (node: Mdast.Nodes): boolean =>
  'children' in node &&
  ((isElement(node) &&
    (node.name === 'video' || node.name === 'audio') &&
    node.children.length > 0) ||
    node.children.some(hasMediaContent));

/**
 * Whether a field may write its stored content as it is. The editor writes a
 * table and HTML in its own spelling, and a table in a block saves itself again
 * until the block holds that spelling. A field with a video or audio that holds
 * something, such as a transcript, keeps its other elements as well, so that they
 * stay as the author wrote them until the field is edited.
 */
const canKeepStored = (content: Mdast.RootContent[]) => {
  const keepsElements = content.some(hasMediaContent);
  const isPlain = (node: Mdast.Nodes): boolean => {
    if (node.type === 'table' || node.type === 'html') return false;
    if (isElement(node) && (!keepsElements || node.name === 'table')) {
      return false;
    }
    return !('children' in node) || node.children.every(isPlain);
  };
  return content.length > 0 && content.every(isPlain);
};

/**
 * A nested editor React component that allows editing of the contents of complex markdown nodes that have nested markdown content (for example, custom directives or JSX elements).
 *
 * @example
 * You can use a type param to specify the type of the mdast node
 *
 * ```tsx
 *
 * interface CalloutDirectiveNode extends LeafDirective {
 *   name: 'callout'
 *   children: Mdast.PhrasingContent[]
 * }
 *
 * return <RC5NestedLexicalEditor<CalloutDirectiveNode> getContent={node => node.children} getUpdatedMdastNode={(node, children) => ({ ...node, children })} />
 * ```
 * @group Custom Editor Primitives
 */
export const RC5NestedLexicalEditor = function <
  T extends Mdast.RootContent,
>(props: {
  /**
   * A function that returns the phrasing content of the mdast node. In most cases, this will be the `children` property of the mdast node, but you can also have multiple nested nodes with their own children.
   */
  getContent: (mdastNode: T) => Mdast.RootContent[];

  /**
   * A function that should return the updated mdast node based on the original mdast node and the new content (serialized as mdast tree) produced by the editor.
   * It calls refuse with the reason when the block cannot take the content, so that a capture fails with it.
   */
  getUpdatedMdastNode: (
    mdastNode: T,
    children: Mdast.RootContent[],
    refuse: (reason: string) => void,
  ) => T;

  /**
   * Props passed to the {@link https://github.com/facebook/lexical/blob/main/packages/lexical-react/src/LexicalContentEditable.tsx | ContentEditable} component.
   */
  contentEditableProps?: React.ComponentProps<typeof ContentEditable>;

  /**
   * Whether or not the editor edits blocks (multiple paragraphs)
   */
  block?: boolean;

  /**
   * Whether the content is stored as plain text on one line, such as a title.
   * The field then takes no line break either.
   */
  singleLine?: boolean;

  /**
   * Whether the field belongs to a block that the author adds and removes as a
   * whole, and not to a section inside one. It then shares the Undo history of
   * the slide, and Backspace in the empty field removes the block.
   */
  ownsBlock?: boolean;

  /**
   * Tells the fields of such a block apart in the text that waits to be saved.
   * A field without a name only holds the sections, which have fields of their own.
   */
  name?: string;
}) {
  const {
    getContent,
    getUpdatedMdastNode,
    contentEditableProps,
    block = false,
    singleLine = false,
    ownsBlock = false,
    name,
  } = props;
  const { mdastNode, lexicalNode, focusEmitter, parentEditor } =
    useNestedEditorContext<T>();
  const updateMdastNode = useMdastNodeUpdater<T>();
  const removeNode = useLexicalNodeRemove();
  const content = getContent(mdastNode);
  const realm = useRealm();

  const [
    rootEditor,
    importVisitors,
    exportVisitors,
    usedLexicalNodes,
    jsxComponentDescriptors,
    directiveDescriptors,
    codeBlockEditorDescriptors,
    jsxIsAvailable,
    nestedEditorChildren,
    lexicalTheme,
  ] = useCellValues(
    rootEditor$,
    importVisitors$,
    exportVisitors$,
    usedLexicalNodes$,
    jsxComponentDescriptors$,
    directiveDescriptors$,
    codeBlockEditorDescriptors$,
    jsxIsAvailable$,
    nestedEditorChildren$,
    lexicalTheme$,
  );

  const setEditorInFocus = usePublisher(editorInFocus$);

  const [editor] = useState(() => {
    const editor = createEditor({
      nodes: usedLexicalNodes,
      theme: realm.getValue(lexicalTheme$),
      // Nodes paste as they are only between editors of the same name. The
      // slide has another name than the fields of its blocks.
      namespace: ownsBlock ? 'NestedEditor' : undefined,
    });
    if (!ownsBlock) markSection(editor);
    return editor;
  });

  // The text of this editor is a field of its block, which a capture of the
  // document passes to the parent editor even while it still has focus.
  const { track } = useNestedFieldCapture<T>({
    lexicalNode,
    parentEditor,
    name: ownsBlock ? name : editor.getKey(),
    block,
    getUpdatedMdastNode,
    editor,
  });

  useEffect(() => {
    focusEmitter.subscribe(() => {
      editor.focus();
    });
  }, [editor, focusEmitter]);

  // The content of the block as it was loaded, until the field shows another.
  // The export of the field drops some of it, such as line breaks.
  const loaded = useRef<{ content: Mdast.RootContent[]; state: EditorState }>();

  useEffect(() => {
    editor.update(() => {
      $getRoot().clear();
      let theContent: Mdast.PhrasingContent[] | Mdast.RootContent[] = content;
      if (block) {
        if (theContent.length === 0) {
          theContent = [{ type: 'paragraph', children: [] }];
        }
      } else {
        theContent = [
          { type: 'paragraph', children: content as Mdast.PhrasingContent[] },
        ];
      }

      importMdastTreeToLexical({
        root: $getRoot(),
        mdastRoot: {
          type: 'root',
          children: theContent,
        },
        visitors: importVisitors,
        directiveDescriptors,
        codeBlockEditorDescriptors,
        jsxComponentDescriptors,
      });
      $onUpdate(() => {
        loaded.current = canKeepStored(content)
          ? { content, state: editor.getEditorState() }
          : undefined;
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, block, importVisitors]);

  useEffect(() => {
    function $exportRoot() {
      return exportLexicalTreeToMdast({
        root: $getRoot(),
        visitors: exportVisitors,
        jsxComponentDescriptors,
        jsxIsAvailable,
        addImportStatements: false,
      }) as unknown as Mdast.Root;
    }

    function readContent() {
      return editor.getEditorState().read(() => {
        const mdast = $exportRoot();
        const content: Mdast.RootContent[] = block
          ? mdast.children
          : (mdast.children[0] as Mdast.Paragraph)!.children;
        return content;
      });
    }

    /** Describes all that the author can change in a state of the field. */
    function describe(state: EditorState) {
      return state.read(() => JSON.stringify($exportRoot()));
    }

    function forgetLoadedIfChanged(state: EditorState) {
      if (
        loaded.current &&
        describe(loaded.current.state) !== describe(state)
      ) {
        loaded.current = undefined;
      }
    }

    /**
     * Handles delete & backspace key events occuring in nested lexical editor content
     * Blocks the event from bubbling if the content is empty
     * @param payload
     * @param editor
     * @returns
     */
    const onCheckDelete = (payload: KeyboardEvent, editor: any) => {
      const editorElement = editor.getRootElement();
      // the innerText here is actually the text before backspace takes effect.
      if (editorElement?.innerText === '\n') {
        if (ownsBlock) {
          removeNode();
          return true;
        }
        //REF removeNode();
        // never remove this nested lexical node, even if the text string is empty
        // if we discover use cases where we want to retain this, we can add a flag
        // but the current use case for this component is that it is holding a place for text
        return true; // trap this event
      }
      return false; // dont trap this event
    };

    function updateParentNode() {
      const shown = readContent();
      // The focus can leave during an update, before its listener runs.
      forgetLoadedIfChanged(editor.getEditorState());
      const stored = loaded.current && structuredClone(loaded.current.content);
      updateMdastNode(track(structuredClone(mdastNode), shown, stored));
    }

    return mergeRegister(
      editor.registerUpdateListener(
        ({ editorState, dirtyElements, dirtyLeaves }) => {
          // A moved cursor changes nothing.
          if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
          forgetLoadedIfChanged(editorState);
        },
      ),
      editor.registerCommand(
        FOCUS_COMMAND,
        () => {
          setEditorInFocus({
            editorType: 'lexical',
            rootNode: lexicalNode,
            editorRef: editor,
          });
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        BLUR_COMMAND,
        (payload) => {
          const relatedTarget = payload.relatedTarget as HTMLElement | null;
          if (
            isPartOftheEditorUI(relatedTarget, rootEditor!.getRootElement()!)
          ) {
            return false;
          }
          updateParentNode();
          setEditorInFocus(null);
          return true;
        },
        COMMAND_PRIORITY_EDITOR,
      ),
      // triggered by codemirror
      editor.registerCommand(
        NESTED_EDITOR_UPDATED_COMMAND,
        () => {
          updateParentNode();
          return true;
        },
        COMMAND_PRIORITY_EDITOR,
      ),
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          setEditorInFocus({
            editorType: 'lexical',
            rootNode: lexicalNode,
            editorRef: editor,
          });
          return false;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerCommand(
        KEY_BACKSPACE_COMMAND,
        onCheckDelete,
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        KEY_DELETE_COMMAND,
        ownsBlock ? () => false : onCheckDelete,
        COMMAND_PRIORITY_CRITICAL,
      ),
      // Only the first paragraph of a field without blocks is saved, so the
      // author cannot start another one.
      editor.registerCommand(
        INSERT_PARAGRAPH_COMMAND,
        () => !block,
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        INSERT_LINE_BREAK_COMMAND,
        () => singleLine,
        COMMAND_PRIORITY_CRITICAL,
      ),
    );
  }, [
    block,
    editor,
    exportVisitors,
    ownsBlock,
    track,
    jsxComponentDescriptors,
    jsxIsAvailable,
    lexicalNode,
    mdastNode,
    removeNode,
    setEditorInFocus,
    singleLine,
    updateMdastNode,
    rootEditor,
  ]);

  return (
    <LexicalNestedComposer initialEditor={editor} initialTheme={lexicalTheme}>
      <RichTextPlugin
        contentEditable={
          <ContentEditable
            {...contentEditableProps}
            className={classNames(
              // The app styles the fields on the slide by the class of the editor.
              ownsBlock ? '_nestedEditor_1e2ox_961' : styles['nestedEditor'],
              contentEditableProps?.className,
            )}
          />
        }
        placeholder={null}
        ErrorBoundary={LexicalErrorBoundary}
      />
      {ownsBlock ? <SlideHistoryPlugin /> : <RC5SharedHistoryPlugin />}
      {nestedEditorChildren.map((Child, index) => (
        <Child key={index} />
      ))}
    </LexicalNestedComposer>
  );
};
