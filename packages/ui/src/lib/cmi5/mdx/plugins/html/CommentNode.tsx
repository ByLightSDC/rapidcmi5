import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useLexicalNodeSelection } from '@lexical/react/useLexicalNodeSelection';
import {
  LexicalExportVisitor,
  MdastImportVisitor,
  useCellValue,
} from '@mdxeditor/editor';
import {
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  $isTextNode,
  CLICK_COMMAND,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  DecoratorNode,
  DOMConversionMap,
  LexicalNode,
  NodeKey,
  SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
  SerializedLexicalNode,
  TextNode,
} from 'lexical';
import { useEffect, useRef } from 'react';
import type { Html, Text } from 'mdast';
import { $isQuoteNode } from '@lexical/rich-text';
import { useToaster } from '../../../../utility/useToaster';
import { editorInPlayback$ } from '../../state/vars';

type StoredComment = SerializedLexicalNode & {
  source: string;
  inline: boolean;
};

// Match the comment tokenizer. Its first character cannot close the
// declaration, and a second comment cannot be part of the first.
function isComment(source: unknown): source is string {
  return (
    typeof source === 'string' &&
    source.length > 7 &&
    source.startsWith('<!--') &&
    !source.startsWith('<!-->') &&
    !source.startsWith('<!--->') &&
    source.indexOf('-->', 4) === source.length - 3
  );
}

function Comment({ id, source }: { id: NodeKey; source: string }) {
  const [editor] = useLexicalComposerContext();
  const [selected, select, clear] = useLexicalNodeSelection(id);
  const playback = useCellValue(editorInPlayback$);
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(
    () =>
      editor.registerCommand(
        CLICK_COMMAND,
        (event) => {
          if (event.target !== marker.current) return false;
          if (!event.shiftKey) clear();
          select(!event.shiftKey || !selected);
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
    [editor, clear, select, selected],
  );
  if (playback) return <span hidden />;
  const text = source.slice(4, -3).trim();
  return (
    <span
      role="note"
      aria-label={`Comment ${text}`.trim()}
      contentEditable={false}
      ref={marker}
      style={{
        display: 'inline-block',
        verticalAlign: 'middle',
        maxWidth: '100%',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        textOverflow: 'ellipsis',
        fontSize: '0.8em',
        padding: '0 0.4em',
        borderRadius: '0.3em',
        backgroundColor: 'var(--rc-tint)',
        color: 'var(--rc-muted)',
        outline: selected
          ? 'var(--rc-focus-width) solid var(--rc-focus)'
          : undefined,
        cursor: 'default',
      }}
    >
      {text || 'Comment'}
    </span>
  );
}

/** The complete source travels with the node through clipboard and history. */
export class CommentNode extends DecoratorNode<JSX.Element> {
  static override getType() {
    return 'slide-comment';
  }

  static override clone(node: CommentNode) {
    return new CommentNode(node.__source, node.__inline, node.__key);
  }

  constructor(
    readonly __source: string,
    readonly __inline: boolean,
    key?: NodeKey,
  ) {
    super(key);
  }

  static override importJSON({ source, inline }: StoredComment) {
    if (!isComment(source) || typeof inline !== 'boolean') {
      throw new Error('Expected a single Markdown comment.');
    }
    return new CommentNode(source, inline);
  }

  // Editors in different fields exchange HTML instead of Lexical data.
  override exportDOM() {
    const element = document.createElement('span');
    element.setAttribute(
      'data-rc5-comment',
      this.__inline ? 'inline' : 'block',
    );
    element.textContent = this.__source;
    return { element };
  }

  static override importDOM(): DOMConversionMap {
    return {
      span: (element) => {
        const kind = element.getAttribute('data-rc5-comment');
        const source = element.textContent;
        if ((kind !== 'inline' && kind !== 'block') || !isComment(source))
          return null;
        return {
          priority: 4,
          conversion: () => ({
            node: new CommentNode(source, kind === 'inline'),
          }),
        };
      },
    };
  }

  override exportJSON(): StoredComment {
    return {
      ...super.exportJSON(),
      source: this.__source,
      inline: this.__inline,
    };
  }

  override createDOM() {
    return document.createElement(this.__inline ? 'span' : 'div');
  }

  override updateDOM(): false {
    return false;
  }

  override isInline() {
    return this.__inline;
  }

  override getTextContent() {
    return this.__source;
  }

  override decorate() {
    return <Comment id={this.__key} source={this.__source} />;
  }
}

/** Check the destination before inserting a comment from another field. */
export function CommentPaste() {
  const [editor] = useLexicalComposerContext();
  const warn = useToaster();
  useEffect(
    () =>
      editor.registerCommand(
        SELECTION_INSERT_CLIPBOARD_NODES_COMMAND,
        ({ nodes, selection }, target) => {
          if (target !== editor) return false;
          const anchor = $isRangeSelection(selection)
            ? selection.anchor.getNode()
            : null;
          const inQuote =
            $isQuoteNode(anchor) || anchor?.getParents().some($isQuoteNode);
          // A fence can close a section. Outside a quote a blank line ends
          // the paragraph containing an inline comment.
          let omitted = false;
          const refused = (node: LexicalNode): boolean => {
            if ($isElementNode(node)) {
              for (const child of node.getChildren()) {
                if (refused(child)) child.remove();
              }
            }
            if (!(node instanceof CommentNode)) return false;
            const unsafe = node
              .getTextContent()
              .split(/\r\n?|\n/)
              .some(
                (line) =>
                  /^\s*:{3,}\s*$/.test(line) ||
                  (node.isInline() && !inQuote && !line.trim()),
              );
            if (unsafe) omitted = true;
            return unsafe;
          };
          for (let i = nodes.length - 1; i >= 0; i--) {
            if (refused(nodes[i])) nodes.splice(i, 1);
          }
          if (omitted)
            warn({
              message: 'Rich text cannot paste this comment here.',
              severity: 'warning',
            });
          return omitted && nodes.length === 0;
        },
        COMMAND_PRIORITY_HIGH,
      ),
    [editor, warn],
  );
  return null;
}

export const importComment: MdastImportVisitor<Html> = {
  priority: 100,
  testNode: (node) => node.type === 'html' && node.value.startsWith('<!--'),
  visitNode({ mdastNode, mdastParent, lexicalParent, actions }) {
    actions.addAndStepInto(
      new CommentNode(
        mdastNode.value,
        lexicalParent.getType() !== 'root' && mdastParent?.type !== 'listItem',
      ),
    );
  },
};

export const exportComment: LexicalExportVisitor<CommentNode, Html> = {
  testLexicalNode: (node): node is CommentNode => node instanceof CommentNode,
  visitLexicalNode({ lexicalNode, mdastParent, actions }) {
    const previous = mdastParent.children.at(-1);
    const next = lexicalNode.getNextSibling();
    // Let the next words join the same run of bold or italic text.
    if (
      (previous?.type === 'strong' || previous?.type === 'emphasis') &&
      $isTextNode(next) &&
      next.getTextContent().trim() &&
      next.hasFormat(previous.type === 'strong' ? 'bold' : 'italic')
    ) {
      const inner = previous.children.at(-1);
      const run =
        inner?.type === 'strong' && next.hasFormat('bold') ? inner : previous;
      run.children.push({
        type: 'html',
        value: lexicalNode.getTextContent(),
      });
      return;
    }
    if (
      mdastParent.type === 'paragraph' &&
      previous?.type === 'text' &&
      previous.value.endsWith('\n') &&
      $isLineBreakNode(lexicalNode.getPreviousSibling())
    ) {
      // Lexical exports a hard break as plain text. Give the Markdown
      // writer the same node as it receives from an unchanged field.
      previous.value = previous.value.slice(0, -1);
      mdastParent.children.push({ type: 'break' });
    }
    actions.appendToParent(mdastParent, {
      type: 'html',
      value: lexicalNode.getTextContent(),
    });
  },
};

// A comment can separate a formatted space from its words. The Markdown
// writer moves the space outside the formatting and leaves empty delimiters.
export const exportCommentSpace: LexicalExportVisitor<TextNode, Text> = {
  priority: 1,
  testLexicalNode: (node): node is TextNode =>
    $isTextNode(node) &&
    (node.hasFormat('bold') || node.hasFormat('italic')) &&
    !node.getTextContent().trim() &&
    (node.getPreviousSibling() instanceof CommentNode ||
      node.getNextSibling() instanceof CommentNode),
  visitLexicalNode({ lexicalNode, mdastParent, actions }) {
    actions.appendToParent(mdastParent, {
      type: 'text',
      value: lexicalNode.getTextContent(),
    });
  },
};
