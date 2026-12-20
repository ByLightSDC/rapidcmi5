import { MdxJsxTextElement, MdxJsxFlowElement } from 'mdast-util-mdx';
import * as Mdast from 'mdast';
import {
  createCellLineBreak,
  discardCellContents,
  isCellElement,
  isJsxElement,
} from '../plugins/table/cellContents';

export function getAttributeValue(
  node: MdxJsxTextElement | MdxJsxFlowElement,
  attributeName: string,
) {
  const attribute = node.attributes.find(
    (a) => a.type === 'mdxJsxAttribute' && a.name === attributeName,
  );
  if (!attribute) {
    return undefined;
  }
  return attribute.value as string | undefined;
}

/**
 * Returns the content of an HTML table cell as inline nodes. A cell is edited
 * as a single paragraph, so paragraphs and unsupported elements are unwrapped.
 * Scripts and styles are discarded with their contents.
 */
export function normalizeTableCellChildren(
  nodes: (Mdast.BlockContent | Mdast.DefinitionContent)[] = [],
): Mdast.PhrasingContent[] {
  console.log('normalizeTableCellChildren', nodes);

  const result = nodes.flatMap(toCellContent);
  console.log('result', result);
  return result;
}

function toCellContent(node: Mdast.RootContent): Mdast.PhrasingContent[] {
  if (node.type === 'paragraph') {
    return node.children.flatMap(toCellContent);
  }
  if (isTag(node, 'br')) {
    return [createCellLineBreak()];
  }
  if (isJsxElement(node)) {
    if (discardCellContents(node)) return [];
    const children = node.children.flatMap(toCellContent);
    return isCellElement(node)
      ? [{ ...node, type: 'mdxJsxTextElement', children }]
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
      children: node.children.flatMap(toCellContent),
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


