import { wordLists } from './wordLists';
import { useEffect } from 'react';
import {
  codeBlockEditorDescriptors$,
  directiveDescriptors$,
  exportLexicalTreeToMdast,
  exportVisitors$,
  importMdastTreeToLexical,
  importVisitors$,
  type LexicalExportVisitor,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  syntaxExtensions$,
  usedLexicalNodes$,
  useRealm,
} from '@mdxeditor/editor';
import type { Realm } from '@mdxeditor/gurx';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $addUpdateTag,
  $createParagraphNode,
  $getRoot,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  COMMAND_PRIORITY_HIGH,
  createEditor,
  HISTORY_PUSH_TAG,
  PASTE_COMMAND,
  type LexicalNode,
} from 'lexical';
import { $isImageNode, type ImageNode } from '../plugins/image/ImageNode';
import {
  $isTableNode,
  type TableNode,
  githubSlugger$,
  slideMarkdownOptions,
  useToaster,
} from '@rapid-cmi5/ui';
import { ActivityType, isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import { isEqualWith } from 'lodash';
import type { Image, Nodes, Root, Table } from 'mdast';
import { fromMarkdown, type Extension } from 'mdast-util-from-markdown';
import { toMarkdown } from 'mdast-util-to-markdown';

const markdownCharacterLimit = 64 * 1024;

// Long words make automatic link detection expensive. A table also mounts
// a separate editor for every cell, even when most of the cells are empty.
function needsPlainText(text: string) {
  if (
    text.length > markdownCharacterLimit ||
    text.split(/\s+/).some((word) => word.length > 1024)
  )
    return true;
  let rows = 0;
  let separators = 0;
  for (const line of text.split('\n')) {
    if (!line.includes('|')) continue;
    rows++;
    separators += line.split('|').length - 1;
    if (rows > 64 || separators > 256) return true;
  }
  return false;
}

function isPortable(node: Nodes): boolean {
  if (
    ((node.type === 'link' || node.type === 'image') &&
      !isSlideAddress(node.url)) ||
    node.type === 'html' ||
    node.type === 'yaml' ||
    node.type.startsWith('mdx') ||
    node.type === 'definition' ||
    node.type === 'footnoteDefinition'
  )
    return false;
  if (
    node.type === 'leafDirective' ||
    node.type === 'containerDirective' ||
    node.type === 'textDirective'
  ) {
    if (
      ActivityType.includes(node.name) ||
      node.name === 'anim' ||
      Object.keys(node.attributes ?? {}).some((name) => /id$/i.test(name))
    )
      return false;
  }
  return !('children' in node) || node.children.every(isPortable);
}

function isMarkdown(tree: Root, text: string) {
  // A line beginning with a hash can also be a comment in a script.
  for (const node of tree.children) {
    if (node.type !== 'heading') continue;
    const end = node.position?.end.offset;
    if (end === undefined || !/^\n[ \t]*\n/.test(text.slice(end))) return false;
  }
  if (
    tree.children.some((node) => {
      switch (node.type) {
        case 'paragraph':
          return node.children.some((child) => child.type === 'image');
        case 'heading':
        case 'list':
        case 'blockquote':
        case 'table':
        case 'containerDirective':
        case 'leafDirective':
          return true;
        case 'code':
          return /^ {0,3}(?:`{3}|~{3})/m.test(text);
        default:
          return false;
      }
    })
  )
    return true;
  return (
    tree.children.length > 1 &&
    tree.children.some(
      (node) =>
        node.type === 'paragraph' &&
        node.children.some(
          (child) => child.type === 'strong' || child.type === 'link',
        ),
    )
  );
}

// Compare the original Markdown fields before the slide writer adds HTML and identifiers.
const tableFields: LexicalExportVisitor<TableNode, Table> = {
  testLexicalNode: $isTableNode,
  visitLexicalNode({ actions, mdastParent, lexicalNode }) {
    actions.appendToParent(mdastParent, lexicalNode.getMdastNode());
  },
};

const imageFields: LexicalExportVisitor<ImageNode, Image> = {
  testLexicalNode: $isImageNode,
  visitLexicalNode({ actions, mdastParent, lexicalNode }) {
    actions.appendToParent(mdastParent, {
      type: 'image',
      url: lexicalNode.getSrc(),
      alt: lexicalNode.getAltText(),
      title: lexicalNode.getTitle() || null,
    });
  },
};

/** Do the slide reader and writer agree on all content before touching the live document? */
function $readBlocks(realm: Realm, text: string) {
  const { mdastExtensions: extensions, write } = slideMarkdownOptions(realm);
  if (
    !extensions.every(
      (entry): entry is Extension | Extension[] =>
        typeof entry === 'object' && entry !== null,
    )
  )
    return null;
  const parse = (source: string) =>
    fromMarkdown(source, {
      extensions: realm.getValue(syntaxExtensions$),
      mdastExtensions: extensions,
    });
  const tree = parse(text);
  if (!isMarkdown(tree, text) || !isPortable(tree)) return null;
  const descriptors = {
    visitors: [...realm.getValue(importVisitors$)],
    jsxComponentDescriptors: realm.getValue(jsxComponentDescriptors$),
    directiveDescriptors: realm.getValue(directiveDescriptors$),
    codeBlockEditorDescriptors: realm.getValue(codeBlockEditorDescriptors$),
  };
  let matches = false;
  const check = createEditor({
    nodes: realm.getValue(usedLexicalNodes$),
    onError: (error) => {
      throw error;
    },
  });
  // A trial read must not consume heading identifiers in the open slide.
  const occurrences = githubSlugger$.occurrences;
  githubSlugger$.reset();
  try {
    check.update(
      () => {
        const root = $getRoot();
        importMdastTreeToLexical({
          ...descriptors,
          root,
          mdastRoot: structuredClone(tree),
        });
        const written = toMarkdown(
          exportLexicalTreeToMdast({
            root,
            visitors: [
              tableFields,
              imageFields,
              ...realm.getValue(exportVisitors$),
            ],
            jsxComponentDescriptors: descriptors.jsxComponentDescriptors,
            jsxIsAvailable: realm.getValue(jsxIsAvailable$),
          }),
          write,
        );
        matches = isEqualWith(tree, parse(written), (before, after, key) => {
          if (key === 'position') return true;
          if (
            key === 'align' &&
            Array.isArray(before) &&
            Array.isArray(after)
          ) {
            // The table writer leaves the default alignment implicit.
            return (
              before.length === after.length &&
              before.every(
                (value, index) =>
                  (value ?? 'left') === (after[index] ?? 'left'),
              )
            );
          }
          return undefined;
        });
      },
      { discrete: true },
    );
  } finally {
    githubSlugger$.occurrences = occurrences;
  }
  if (!matches) return null;

  const nodes: LexicalNode[] = [];
  importMdastTreeToLexical({
    ...descriptors,
    mdastRoot: tree,
    root: {
      getType: () => 'root',
      append: (node: LexicalNode) => nodes.push(node),
    },
  });
  return nodes.length ? nodes : null;
}

export function useMarkdownPaste(enabled: boolean) {
  const [editor] = useLexicalComposerContext();
  const realm = useRealm();
  const notify = useToaster();
  useEffect(() => {
    if (!enabled) return;
    let plain = false;
    const keyDown = (event: KeyboardEvent) => {
      plain =
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'v';
    };
    const clear = () => {
      plain = false;
    };
    document.addEventListener('keydown', keyDown, true);
    document.addEventListener('keyup', clear, true);
    const unregister = editor.registerCommand(
      PASTE_COMMAND,
      (event, source) => {
        if (
          plain ||
          source !== editor ||
          !editor.isEditable() ||
          editor.isComposing() ||
          !(event instanceof ClipboardEvent) ||
          !event.clipboardData
        )
          return false;
        const data = event.clipboardData;
        if (data.types.some((type) => type !== 'text/plain')) {
          // Word can add a picture of the text, so files do not matter here.
          if (data.types.includes('application/x-lexical-editor')) return false;
          const html = wordLists(data.getData('text/html'));
          if (!html) return false;
          // Use the same importers as a web paste, including the checks on links and media.
          const clipboardData = new DataTransfer();
          clipboardData.setData('text/plain', data.getData('text/plain'));
          clipboardData.setData('text/html', html);
          const handled = editor.dispatchCommand(
            PASTE_COMMAND,
            new ClipboardEvent('paste', { clipboardData }),
          );
          if (handled) event.preventDefault();
          return handled;
        }
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return false;
        const text = event.clipboardData
          .getData('text/plain')
          .replace(/\r\n?/g, '\n');
        if (needsPlainText(text)) {
          event.preventDefault();
          $addUpdateTag(HISTORY_PUSH_TAG);
          // A plain paste also skips automatic link detection on long runs of text.
          editor.update(() => selection.insertRawText(text), {
            skipTransforms: true,
          });
          notify({
            message: 'Large paste inserted as plain text.',
            severity: 'info',
          });
          return true;
        }
        if (!selection.isCollapsed()) return false;
        const paragraph = selection.anchor.getNode();
        if (
          !$isParagraphNode(paragraph) ||
          !paragraph.isEmpty() ||
          !paragraph.getParent()?.is($getRoot())
        )
          return false;
        let nodes;
        try {
          nodes = $readBlocks(realm, text);
        } catch {
          // The normal paste handler retains text that the slide reader cannot represent.
          return false;
        }
        if (!nodes) return false;
        event.preventDefault();
        $addUpdateTag(HISTORY_PUSH_TAG);
        if (!$isParagraphNode(nodes.at(-1))) nodes.push($createParagraphNode());
        $getRoot().splice(paragraph.getIndexWithinParent(), 1, nodes);
        const last = nodes.at(-1);
        if ($isParagraphNode(last)) last.selectEnd();
        return true;
      },
      COMMAND_PRIORITY_HIGH,
    );
    return () => {
      document.removeEventListener('keydown', keyDown, true);
      document.removeEventListener('keyup', clear, true);
      unregister();
    };
  }, [editor, enabled, notify, realm]);
}
