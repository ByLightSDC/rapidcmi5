import { ElementNode } from 'lexical';
import * as Mdast from 'mdast';
import { normalizeTableCellChildren } from '../../util/mdastHelpers';
import { $createTableNode } from './TableNode';
import { MdastImportVisitor } from '@mdxeditor/editor';

export const MdastTableVisitor: MdastImportVisitor<Mdast.Table> = {
  testNode: 'table',
  visitNode({ mdastNode, lexicalParent }) {
    const children = mdastNode.children.map((row) => ({
      ...row,
      children: row.children.map((cell) => ({
        ...cell,
        children: normalizeTableCellChildren(cell.children),
      })),
    }));
    (lexicalParent as ElementNode).append(
      $createTableNode({ ...mdastNode, children }),
    );
  },
};
