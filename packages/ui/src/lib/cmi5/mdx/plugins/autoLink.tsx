import { $isAutoLinkNode } from '@lexical/link';
import { AutoLinkPlugin } from '@lexical/react/LexicalAutoLinkPlugin';
import {
  LexicalComposerContext,
  useLexicalComposerContext,
} from '@lexical/react/LexicalComposerContext';
import {
  addComposerChild$,
  addNestedEditorChild$,
  addTableCellEditorChild$,
  linkPlugin,
  realmPlugin,
} from '@mdxeditor/editor';
import { $isTextNode, type LexicalEditor, type TextNode } from 'lexical';
import { useMemo } from 'react';

// These are the addresses that the link plugin of MDXEditor recognizes.
const webAddress =
  /((https?:\/\/(www\.)?)|(www\.))[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&//=]*)/;
const mailAddress =
  /(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))/;

/** The text nodes that Lexical searches together for an address. */
function $searched(node: TextNode) {
  const nodes = [node];
  let next = node.getNextSibling();
  while ($isTextNode(next) && next.isSimpleText()) {
    nodes.push(next);
    if (/\s/.test(next.getTextContent())) break;
    next = next.getNextSibling();
  }
  return nodes;
}

/**
 * Lexical looks for addresses in the text alone, so it also links inline code.
 * This editor leaves code out of that search.
 */
function skipCode(editor: LexicalEditor) {
  let text = '';
  let textWithoutCode = '';
  const find =
    (address: RegExp, toUrl: (found: string) => string) => (rest: string) => {
      // Lexical continues with the rest of the text after each address.
      const match = address.exec(
        text.endsWith(rest)
          ? textWithoutCode.slice(text.length - rest.length)
          : rest,
      );
      return (
        match && {
          index: match.index,
          length: match[0].length,
          text: match[0],
          url: toUrl(match[0]),
        }
      );
    };
  const register: LexicalEditor['registerNodeTransform'] = (type, transform) =>
    editor.registerNodeTransform(type, (node) => {
      if ($isTextNode(node)) {
        if (node.hasFormat('code')) {
          const link = node.getParent();
          if ($isAutoLinkNode(link)) {
            link.getChildren().forEach((child) => link.insertBefore(child));
            link.remove();
          }
          return;
        }
        const nodes = $searched(node);
        text = nodes.map((part) => part.getTextContent()).join('');
        textWithoutCode = nodes
          .map((part) =>
            part.hasFormat('code')
              ? '\n'.repeat(part.getTextContentSize())
              : part.getTextContent(),
          )
          .join('');
      }
      transform(node);
    });
  return {
    editor: Object.create(editor, {
      registerNodeTransform: { value: register },
    }) as LexicalEditor,
    matchers: [
      find(webAddress, (found) =>
        found.startsWith('http') ? found : `https://${found}`,
      ),
      find(mailAddress, (found) => `mailto:${found}`),
    ],
  };
}

function AutoLinks() {
  const [editor, context] = useLexicalComposerContext();
  const { editor: textEditor, matchers } = useMemo(
    () => skipCode(editor),
    [editor],
  );
  return (
    <LexicalComposerContext.Provider value={[textEditor, context]}>
      <AutoLinkPlugin matchers={matchers} />
    </LexicalComposerContext.Provider>
  );
}

const autoLinkPlugin = realmPlugin({
  init: (realm) =>
    realm.pubIn({
      [addComposerChild$]: AutoLinks,
      [addNestedEditorChild$]: AutoLinks,
      [addTableCellEditorChild$]: AutoLinks,
    }),
});

/** Links, where an address in the text becomes one and an address in code does not. */
export const textLinkPlugins = () => [
  linkPlugin({ disableAutoLink: true }),
  autoLinkPlugin(),
];
