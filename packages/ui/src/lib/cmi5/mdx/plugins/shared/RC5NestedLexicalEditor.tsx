import {
  $addUpdateTag,
  $getNodeByKey,
  $getRoot,
  $onUpdate,
  HISTORIC_TAG,
  HISTORY_PUSH_TAG,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
  SKIP_DOM_SELECTION_TAG,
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
  SerializedEditorState,
} from 'lexical';
import * as Mdast from 'mdast';

import { isAlignment } from './useSectionAlignment';
import styles from './styles.module.css';
import {
  NESTED_EDITOR_UPDATED_COMMAND,
  codeBlockEditorDescriptors$,
  directiveDescriptors$,
  editorInFocus$,
  exportVisitors$,
  historyState$ as slideHistory$,
  importVisitors$,
  isPartOftheEditorUI,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  lexicalTheme$,
  nestedEditorChildren$,
  rootEditor$,
  useLexicalNodeRemove,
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
import { historyState$ as fieldHistory$ } from '../history/vars';
import { RC5SharedHistoryPlugin } from '../history/RC5SharedHistoryPlugin';
import { SlideHistoryPlugin } from '../history/SlideHistoryPlugin';
import {
  isBeingLeft,
  passOnAsOneStep,
  passOnWithoutStep,
  takeOverSteps,
  tellSteps,
  whileLeaving,
} from '../history/steps';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  $changeSections,
  contentOf,
  follow,
  holds,
  isFollowing,
  sectionChange,
  wouldLoseDraft,
} from './followUndo';
import {
  PASS_ON_TAG,
  afterDrawing,
  editorAtWork,
  editorsAround,
  passToSlide,
} from './passToSlide';
import {
  holdsMdast,
  isSection,
  markSection,
  useNestedFieldCapture,
} from './useNestedFieldCapture';

const emptyState: SerializedEditorState = {
  root: {
    type: 'root',
    version: 1,
    children: [],
    direction: null,
    format: '',
    indent: 0,
  },
};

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
    if (
      node.type === 'table' ||
      (node.type === 'html' && !node.value.startsWith('<!--'))
    )
      return false;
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
  const { track, draft } = useNestedFieldCapture<T>({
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

  // The content of the block as it was loaded, for as often as the field shows it.
  // The export of the field drops some of it, such as line breaks.
  const loaded = useRef<{ content: Mdast.RootContent[]; state: EditorState }>();

  // What the field showed for each content that its block has held, so that Undo
  // keeps the blocks in the field and their fields open.
  const states = useRef(new Map<string, EditorState>());
  const held = useRef<string>();
  const keepLoaded = useCallback(
    (content: Mdast.RootContent[], state = editor.getEditorState()) => {
      held.current = contentOf(content);
      states.current.set(held.current, state);
      loaded.current = canKeepStored(content) ? { content, state } : undefined;
    },
    [editor],
  );

  function $load(content: Mdast.RootContent[]) {
    $getRoot().clear();
    let theContent = content;
    if (block) {
      if (theContent.length === 0) {
        theContent = [{ type: 'paragraph', children: [] }];
      }
    } else {
      theContent = [
        { type: 'paragraph', children: content as Mdast.PhrasingContent[] },
      ];
    }

    $add(theContent);
  }

  /** Adds the content at the end of the field. */
  function $add(content: Mdast.RootContent[]) {
    importMdastTreeToLexical({
      root: $getRoot(),
      mdastRoot: {
        type: 'root',
        children: content,
      },
      visitors: importVisitors,
      directiveDescriptors,
      codeBlockEditorDescriptors,
      jsxComponentDescriptors,
    });
  }
  const latest = useRef({ getContent, $load, $add });
  useLayoutEffect(() => {
    latest.current = { getContent, $load, $add };
  });

  // Only leave a field for Undo when the next step removes its whole block.
  // On an existing block even an empty history must leave the cursor in place.
  const undoRemovesBlock = useCallback(() => {
    const previous = realm.getValue(slideHistory$).undoStack.at(-1);
    const field = editor.getRootElement();
    if (!rootEditor || previous?.editor !== rootEditor || !field) return false;
    return rootEditor.getEditorState().read(() =>
      $getRoot()
        .getChildrenKeys()
        .some(
          (key) =>
            !previous.editorState._nodeMap.has(key) &&
            rootEditor.getElementByKey(key)?.contains(field),
        ),
    );
  }, [editor, realm, rootEditor]);

  useEffect(() => {
    if (ownsBlock && name !== undefined) {
      const place = `${lexicalNode.getKey()} ${name}`;
      takeOverSteps(editor, place, realm.getValue(slideHistory$));
    }
  }, [editor, lexicalNode, name, ownsBlock, realm]);

  useEffect(() => {
    // Loading a field restores the slide as it is. Recording each field would
    // put unchanged content on the shared Undo stack and clear Redo.
    editor.update(
      () => {
        $load(content);
        $onUpdate(() => {
          keepLoaded(content);
          // A form can change a section before the field ever gets the cursor.
          const history = realm.getValue(fieldHistory$);
          if (
            !ownsBlock &&
            !history.current?.editor.getRootElement()?.isConnected
          ) {
            history.current = { editor, editorState: editor.getEditorState() };
          }
        });
      },
      { tag: [HISTORIC_TAG, PASS_ON_TAG] },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, block, importVisitors]);

  // Undo and Redo on the slide change the block, and the field follows them.
  useEffect(() => {
    const key = lexicalNode.getKey();
    /** Gives what a field shows for the content, or nothing if it cannot. */
    function stateOf(content: Mdast.RootContent[]) {
      let isRead = false;
      const state = editor.parseEditorState(emptyState, () => {
        latest.current.$load(content);
        isRead = true;
      });
      return isRead ? state : undefined;
    }
    return parentEditor.registerUpdateListener(({ editorState, tags }) => {
      // What a field passes on is shown in it already.
      if (!tags.has(HISTORIC_TAG) || tags.has(PASS_ON_TAG)) return;
      const next = editorState.read(() => {
        const node = $getNodeByKey(key);
        return node && holdsMdast(node)
          ? latest.current.getContent(node.getMdastNode() as T)
          : undefined;
      });
      if (!next) return;
      const wanted = contentOf(next);
      if (wanted === held.current) return;

      // An update that still runs can hold typed text, and Lexical would drop the
      // tag of a state that is set before it ends. A read ends it.
      editor.read(() => undefined);
      const waiting = draft();
      if (waiting && contentOf(waiting) !== held.current) return;
      const kept = states.current.get(wanted);
      // A field without a block has no place for the cursor, and Lexical takes
      // no such state. The content loads with an empty paragraph instead.
      const known = kept?.read(() => $getRoot().isEmpty()) ? undefined : kept;
      const change =
        !known && ownsBlock && name === undefined
          ? sectionChange(editor.getEditorState(), next)
          : undefined;
      const stays = (key: string) =>
        known ? holds(known, key) : Boolean(change?.kept.has(key));
      if (rootEditor && wouldLoseDraft(rootEditor, editor, stays)) return;

      // Half of a text would be stored when the author leaves the field.
      const state = known ?? stateOf(next);
      if (!state) return;
      // The cursor of the state would take the focus from another field.
      const hasFocus = document.activeElement === editor.getRootElement();
      follow(editor, () => {
        if (change) {
          editor.update(
            () =>
              $changeSections(
                change,
                latest.current.$add,
                (content) => stateOf(content) !== undefined,
              ),
            {
              tag: [HISTORIC_TAG, SKIP_DOM_SELECTION_TAG],
              discrete: true,
            },
          );
        } else {
          editor.setEditorState(hasFocus ? state : state.clone(null), {
            tag: HISTORIC_TAG,
          });
        }
      });
      // Undo from inside the field shows the state only after the key press.
      keepLoaded(next, change ? undefined : state);
    });
  }, [
    draft,
    editor,
    keepLoaded,
    lexicalNode,
    name,
    ownsBlock,
    parentEditor,
    rootEditor,
  ]);

  // Undo and Redo can change the list of sections without the block. The slide
  // takes it at once, because no field holds it as text that waits.
  useEffect(() => {
    if (!ownsBlock || name !== undefined) return undefined;
    return editor.registerUpdateListener((update) => {
      const { dirtyElements, prevEditorState, tags } = update;
      if (
        !prevEditorState.isEmpty() &&
        dirtyElements.size > 0 &&
        tags.has(HISTORIC_TAG) &&
        !tags.has(PASS_ON_TAG) &&
        !isFollowing(editor)
      ) {
        // The cursor stays where the author is.
        passToSlide(editor, [
          HISTORIC_TAG,
          PASS_ON_TAG,
          SKIP_DOM_SELECTION_TAG,
        ]);
      }
    });
  }, [editor, name, ownsBlock]);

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

    /** Returns the loaded content while the field shows it, also after Undo. */
    function readStored() {
      if (!loaded.current) return undefined;
      const { content, state } = loaded.current;
      return describe(state) === describe(editor.getEditorState())
        ? structuredClone(content)
        : undefined;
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

    /** Says whether a section with its own history is around the block. */
    const isInSection = () => editorsAround(parentEditor).some(isSection);

    let leavingForUndo = false;
    /**
     * Writes the text of the field into its block. A change that the field has a
     * step of its own for needs no other one while the author stays.
     */
    function updateParentNode(
      leaving = isBeingLeft(editor),
      when = (pass: () => void) => pass(),
    ) {
      const shown = readContent();
      const stored = readStored();
      const content = contentOf(stored ?? shown);
      const isChanged = content !== held.current;
      held.current = content;
      states.current.set(content, editor.getEditorState());
      // Undo can move the block, which takes the focus from the field. The slide
      // would get the old text as a new step, and Redo would have nothing left.
      if (leaving && !isChanged && editorAtWork(parentEditor)) return;
      const slideHistory = realm.getValue(slideHistory$);
      const write = () => {
        const next = track(structuredClone(mdastNode), shown, stored);
        parentEditor.update(
          () => {
            $addUpdateTag(HISTORY_PUSH_TAG);
            // The slide would put its own cursor back and take the focus from
            // the menu or dialog that the author has just opened.
            $addUpdateTag(SKIP_DOM_SELECTION_TAG);
            if ($getNodeByKey(lexicalNode.getKey())) {
              lexicalNode.setMdastNode({ ...mdastNode, ...next });
            }
          },
          { discrete: true },
        );
        parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
      };
      if (!leaving && ownsBlock && name !== undefined && !isInSection()) {
        passOnWithoutStep(editor, slideHistory, write);
        return;
      }
      passOnAsOneStep(
        editor,
        rootEditor ?? parentEditor,
        {
          slide: slideHistory,
          sections: realm.getValue(fieldHistory$),
        },
        isChanged,
        ownsBlock,
        leaving ? () => whileLeaving(parentEditor, write) : write,
        when,
      );
      // A save writes a section while the cursor stays in it, and the toolbar
      // then has to go on showing the steps of the section.
      if (!ownsBlock && editor.getRootElement() === document.activeElement)
        tellSteps(editor, realm.getValue(fieldHistory$));
    }

    // A fresh section has no edits of its own. The change that put it on the
    // slide belongs to the surrounding editor.
    const undoIsOfSlide = () =>
      !ownsBlock &&
      (isAlignment(realm, editor, 'undo') ||
        (undoRemovesBlock() &&
          !realm
            .getValue(fieldHistory$)
            .undoStack.some((step) => step.editor === editor)));

    const redoIsOfSlide = () =>
      !ownsBlock && isAlignment(realm, editor, 'redo');

    return mergeRegister(
      editor.registerUpdateListener(({ dirtyElements, dirtyLeaves, tags }) => {
        // A moved cursor changes nothing.
        if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return;
        // Undo and Redo go through steps that the slide can already hold, also
        // after the author has left the field. In a section the text waits for
        // the author to leave, because writing it there ends the visit.
        if (
          ownsBlock &&
          name !== undefined &&
          tags.has(HISTORIC_TAG) &&
          held.current !== undefined &&
          !isFollowing(editor) &&
          !(
            isInSection() && editor.getRootElement() === document.activeElement
          ) &&
          contentOf(readStored() ?? readContent()) !== held.current
        ) {
          updateParentNode();
        }
      }),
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
      // The history of the sections has turned Undo off before this.
      editor.registerCommand(
        FOCUS_COMMAND,
        (_, source) => {
          if (source !== editor) return false;
          if (undoIsOfSlide()) editor.dispatchCommand(CAN_UNDO_COMMAND, true);
          if (redoIsOfSlide()) editor.dispatchCommand(CAN_REDO_COMMAND, true);
          return false;
        },
        COMMAND_PRIORITY_EDITOR,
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
          if (!leavingForUndo) {
            updateParentNode(true, (pass) => afterDrawing(parentEditor, pass));
          }
          setEditorInFocus(null);
          return true;
        },
        COMMAND_PRIORITY_EDITOR,
      ),
      editor.registerCommand(
        UNDO_COMMAND,
        (_, source) => {
          if (source !== editor || !rootEditor || !undoIsOfSlide())
            return false;
          // A field removed while focused writes to its parent during removal.
          // Leave the unchanged field before the slide restores its old nodes.
          if (undoRemovesBlock()) {
            leavingForUndo = true;
            editor.blur();
            leavingForUndo = false;
          }
          return rootEditor.dispatchCommand(UNDO_COMMAND, undefined);
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        REDO_COMMAND,
        (_, source) => {
          if (source !== editor || !rootEditor || !redoIsOfSlide())
            return false;
          return rootEditor.dispatchCommand(REDO_COMMAND, undefined);
        },
        COMMAND_PRIORITY_LOW,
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
    parentEditor,
    name,
    ownsBlock,
    track,
    realm,
    undoRemovesBlock,
    jsxComponentDescriptors,
    jsxIsAvailable,
    lexicalNode,
    mdastNode,
    removeNode,
    setEditorInFocus,
    singleLine,
    rootEditor,
  ]);

  return (
    <LexicalNestedComposer initialEditor={editor} initialTheme={lexicalTheme}>
      <RichTextPlugin
        contentEditable={
          <ContentEditable
            {...contentEditableProps}
            data-rc-block-field={
              block && !singleLine && (!ownsBlock || name === 'content')
                ? ''
                : undefined
            }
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
