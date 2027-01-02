import { MdxJsxFlowElement } from 'mdast-util-mdx';
import * as Mdast from 'mdast';
import {
  createCellLineBreak,
  discardCellContents,
  cellAttributes,
  isCellBlock,
  isCellElement,
  isJsxElement,
} from '../plugins/table/cellContents';

// Markdown also wraps inline media in paragraphs. Older slides used a div for a styled word.
const separateLines = (left: Mdast.RootContent, right: Mdast.RootContent) =>
  (left.type === 'paragraph' && right.type === 'paragraph') ||
  isCellBlock(left) ||
  isCellBlock(right) ||
  (isTag(left, 'div') && isTag(right, 'div'));

/**
 * Returns the content of a table cell as inline nodes. A cell is edited
 * as a single paragraph, so paragraphs and unsupported elements are unwrapped.
 * Scripts and styles are discarded with their contents.
 */
export function normalizeTableCellChildren(
  nodes: Mdast.RootContent[] = [],
  parent?: Mdast.Nodes,
): Mdast.PhrasingContent[] {
  const result: Mdast.PhrasingContent[] = [];
  let previous: Mdast.RootContent | undefined;
  for (const [index, node] of nodes.entries()) {
    const next = nodes[index + 1];
    if (
      node.type === 'text' &&
      !node.value.trim() &&
      previous &&
      next &&
      separateLines(previous, next)
    )
      continue;
    const content = toCellContent(node, parent);
    if (!content.length) continue;
    if (previous && separateLines(previous, node))
      result.push(createCellLineBreak());
    result.push(...content);
    previous = node;
  }
  return result;
}

function toCellContent(
  node: Mdast.RootContent,
  parent?: Mdast.Nodes,
): Mdast.PhrasingContent[] {
  if (node.type === 'paragraph') {
    return normalizeTableCellChildren(node.children, parent);
  }
  if (isTag(node, 'br') || node.type === 'break') {
    return [createCellLineBreak()];
  }
  if (isJsxElement(node)) {
    if (discardCellContents(node)) return [];
    const children = normalizeTableCellChildren(node.children, node);
    return isCellElement(node, parent)
      ? [
          {
            ...node,
            type: 'mdxJsxTextElement',
            attributes: cellAttributes(node),
            children,
          },
        ]
      : children;
  }
  if (node.type === 'containerDirective') {
    // The block content of a directive is not inline, so it is not filtered.
    return [node as unknown as Mdast.PhrasingContent];
  }
  if (!isTableContent(node)) {
    return [];
  }
  if (!('children' in node)) {
    return [node];
  }
  return [
    {
      ...node,
      children: normalizeTableCellChildren(node.children),
    } as unknown as Mdast.PhrasingContent,
  ];
}

function isTableContent(node: any): node is Mdast.TableContent {
  return (
    node &&
    typeof node.type === 'string' &&
    node.type !== 'paragraph' &&
    node.type !== 'heading' &&
    node.type !== 'blockquote' &&
    node.type !== 'list' &&
    node.type !== 'code' &&
    node.type !== 'definition' &&
    node.type !== 'footnoteDefinition'
  );
}

export function isTag(node: any, tagName: string): node is MdxJsxFlowElement {
  return (
    node &&
    (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') &&
    node.name === tagName
  );
}
