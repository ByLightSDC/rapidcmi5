/*
 * Copyright (c) 2025 By Light Professional IT Services LLC
 * All rights reserved.
 */
import * as Mdast from 'mdast';
import { MdastImportVisitor } from '@mdxeditor/editor';
import { MdxJsxTextElement, MdxJsxFlowElement } from 'mdast-util-mdx';
import { RootNode } from 'lexical';
import { $createTableNode } from './TableNode';
import { extractCaption, extractRows, joinLines } from './methods';

/** Links use the id of a table and screen readers use its label. */
const keptAttributes = ['id', 'aria-label'];

export const MdastJsxTableVisitor: MdastImportVisitor<
  MdxJsxFlowElement | MdxJsxTextElement
> = {
  testNode: (node) => {
    // match both 'mdxJsxFlowElement' (Block) AND 'mdxJsxTextElement' (Inline)
    return (
      (node.type === 'mdxJsxFlowElement' ||
        node.type === 'mdxJsxTextElement') &&
      node.name === 'table'
    );
  },
  visitNode({ mdastNode, lexicalParent }) {
    // console.log('MdastJsxTableVisitor', mdastNode);

    // Convert children into mdast table rows + cells
    const rows = extractRows(mdastNode);

    // Extract attributes
    let data = undefined;
    if (mdastNode.attributes) {
      const hProperties: Record<string, string> = {};

      const styleAttr = mdastNode.attributes.find(
        (a) => a.type === 'mdxJsxAttribute' && a.name === 'style',
      );
      if (styleAttr && typeof styleAttr.value === 'string') {
        hProperties['style'] = styleAttr.value;
      }

      const contentWidthAttr = mdastNode.attributes.find(
        (a) => a.type === 'mdxJsxAttribute' && a.name === 'data-content-width',
      );
      if (contentWidthAttr && typeof contentWidthAttr.value === 'string') {
        hProperties['contentWidth'] = contentWidthAttr.value;
      }

      // The other data attributes hold table settings such as striped rows.
      for (const attribute of mdastNode.attributes) {
        if (
          attribute.type === 'mdxJsxAttribute' &&
          attribute.name.startsWith('data-') &&
          attribute.name !== 'data-content-width' &&
          typeof attribute.value === 'string'
        ) {
          hProperties[attribute.name] = attribute.value;
        } else if (
          attribute.type === 'mdxJsxAttribute' &&
          keptAttributes.includes(attribute.name) &&
          typeof attribute.value === 'string'
        ) {
          hProperties[attribute.name] = joinLines(attribute.value);
        }
      }

      if (Object.keys(hProperties).length > 0) {
        data = { hProperties };
      }
    }

    const caption = extractCaption(mdastNode.children);

    const tableNode: Mdast.Table = {
      type: 'table',
      align: [],
      children: rows,
      data: { ...mdastNode.data, ...data, ...(caption && { caption }) }, // Pass data to node
    };

    const table = $createTableNode(tableNode);
    //console.log('NEW create table node here', table);
    (lexicalParent as RootNode).append(table);
  },
};
