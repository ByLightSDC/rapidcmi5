import { MdastImportVisitor } from '@mdxeditor/editor';
import * as Mdast from 'mdast';

import { githubSlugger$ } from '.';
import { $createTocHeadingNode } from './TocHeading';
import { visit } from 'unist-util-visit';

export function headingVisitor(
  readOnly: boolean,
): MdastImportVisitor<Mdast.Heading> {
  return {
    testNode: 'heading',
    visitNode: function ({ mdastNode, actions }): void {
      if (readOnly && !mdastNode.children.length) return;
      const slugger = githubSlugger$;

      const cleanedHeading: string[] = [];
      visit(mdastNode, (node) => {
        if (node.type === 'text') {
          cleanedHeading.push(node.value);
        }
      });

      const slug = slugger.slug(cleanedHeading.join(' '));
      const headingNode = $createTocHeadingNode(`h${mdastNode.depth}`, slug);
      actions.addAndStepInto(headingNode);
    },
  };
}
