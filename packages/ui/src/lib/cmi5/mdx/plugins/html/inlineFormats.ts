import type { LexicalVisitor, MdastImportVisitor } from '@mdxeditor/editor';
import { $createTextNode } from 'lexical';
import {
  IS_CODE,
  IS_BOLD,
  IS_ITALIC,
  IS_UNDERLINE,
  IS_STRIKETHROUGH,
  IS_SUBSCRIPT,
  IS_SUPERSCRIPT,
  IS_HIGHLIGHT,
} from '@mdxeditor/editor';
import type { PhrasingContent } from 'mdast';
import { mergeStyleAttributes } from '../../util/mergeStyleAttributes';

const marks = {
  strong: IS_BOLD,
  em: IS_ITALIC,
  u: IS_UNDERLINE,
  del: IS_STRIKETHROUGH,
  sub: IS_SUBSCRIPT,
  sup: IS_SUPERSCRIPT,
  code: IS_CODE,
  mark: IS_HIGHLIGHT,
} as const;

/**
 * A text effect opens a separate editor. Pass the surrounding formats into
 * that editor as part of the label so that they also survive editing it.
 */
function effectContent(
  children: PhrasingContent[],
  format: number,
  style: string,
): PhrasingContent[] {
  const [only] = children;
  if (
    format &&
    children.length === 1 &&
    only.type === 'mdxJsxTextElement' &&
    only.name === 'span'
  ) {
    return [{ ...only, children: effectContent(only.children, format, style) }];
  }
  let content = children;
  for (const [name, bit] of Object.entries(marks)) {
    if (format & bit)
      content = [
        { type: 'mdxJsxTextElement', name, attributes: [], children: content },
      ];
  }
  if (style)
    content = [
      {
        type: 'mdxJsxTextElement',
        name: 'span',
        attributes: [{ type: 'mdxJsxAttribute', name: 'style', value: style }],
        children: content,
      },
    ];
  return content;
}

/**
 * Text reads only its immediate parent's marks. Carry both through inline
 * containers before their usual visitors add their own marks.
 */
export const inheritFormats: MdastImportVisitor<PhrasingContent> = {
  priority: 100,
  testNode: (node) =>
    node.type === 'strong' ||
    node.type === 'emphasis' ||
    node.type === 'delete' ||
    node.type === 'highlight' ||
    node.type === 'link' ||
    node.type === 'inlineCode' ||
    node.type === 'mdxJsxTextElement' ||
    (node.type === 'textDirective' && node.name === 'fx'),
  visitNode({ mdastNode, actions, lexicalParent }) {
    const style = actions.getParentStyle();
    if (mdastNode.type === 'inlineCode' && style) {
      actions.addAndStepInto(
        $createTextNode(mdastNode.value)
          .setFormat(actions.getParentFormatting() | IS_CODE)
          .setStyle(style),
      );
      return;
    }
    if (mdastNode.type === 'textDirective') {
      mdastNode.children = effectContent(
        mdastNode.children,
        actions.getParentFormatting(),
        style,
      );
      actions.nextVisitor();
      return;
    }
    actions.addFormatting(0);
    if (mdastNode.type === 'mdxJsxTextElement') {
      const [attribute] = mdastNode.attributes;
      const own =
        mdastNode.attributes.length === 1 &&
        attribute.type === 'mdxJsxAttribute' &&
        attribute.name === 'style' &&
        typeof attribute.value === 'string'
          ? attribute.value
          : undefined;
      if (mdastNode.attributes.length === 0 || own !== undefined) {
        const mark = Object.entries(marks).find(
          ([name]) => name === mdastNode.name,
        );
        if (mark || (mdastNode.name === 'span' && own !== undefined)) {
          if (mark) actions.addFormatting(mark[1]);
          const combined =
            style && own ? style.replace(/;?$/, '; ') + own : (own ?? style);
          if (combined) actions.addStyle(combined);
          actions.visitChildren(mdastNode, lexicalParent);
          return;
        }
      }
      const styled = mdastNode.attributes.find(
        (attr) => attr.type === 'mdxJsxAttribute' && attr.name === 'style',
      );
      if (styled) {
        // A language span keeps its own attributes on the element. Apply the
        // inherited declarations first so the inner span still takes precedence.
        if (style && typeof styled.value === 'string') {
          const value = mergeStyleAttributes(style, styled.value);
          mdastNode.attributes = mdastNode.attributes.map((attr) =>
            attr === styled ? { ...attr, value } : attr,
          );
        }
        actions.nextVisitor();
        return;
      }
    }
    if (style) actions.addStyle(style);
    actions.nextVisitor();
  },
};

// Adjacent runs can share a single pair of delimiters across a change of format.
export const joinStrike: LexicalVisitor = {
  shouldJoin: (left, right) =>
    left.type === 'delete' && right.type === 'delete',
  join(left, right) {
    if (left.type === 'delete' && right.type === 'delete')
      left.children.push(...right.children);
    return left;
  },
};
