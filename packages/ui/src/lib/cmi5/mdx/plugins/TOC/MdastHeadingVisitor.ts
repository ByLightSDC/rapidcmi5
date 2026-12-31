import { MdastImportVisitor } from '@mdxeditor/editor';
import GithubSlugger from 'github-slugger';
import * as Mdast from 'mdast';

import { githubSlugger$, $createTocHeadingNode } from './TocHeading';
import { visit } from 'unist-util-visit';

export function headingVisitor(
  readOnly: boolean,
): MdastImportVisitor<Mdast.Heading> {
  // The names on a slide for reading do not depend on what else was opened,
  // so a link to a heading finds it in Preview and on every visit.
  const slugger = readOnly ? new GithubSlugger() : githubSlugger$;
  return {
    testNode: 'heading',
    visitNode: function ({ mdastNode, actions }): void {
      if (readOnly && !mdastNode.children.length) return;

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
