import { commentFromMarkdown } from '../plugins/html/comment';
import { mdxJsxFromMarkdown, mdxJsxToMarkdown } from 'mdast-util-mdx-jsx';
import {
  highlightMarkFromMarkdown,
  highlightMarkToMarkdown,
} from 'mdast-util-highlight-mark';
import { mathFromMarkdown, mathToMarkdown } from 'mdast-util-math';
import {
  gfmStrikethroughFromMarkdown,
  gfmStrikethroughToMarkdown,
} from 'mdast-util-gfm-strikethrough';
import {
  frontmatterFromMarkdown,
  frontmatterToMarkdown,
} from 'mdast-util-frontmatter';
import {
  toMarkdown,
  type Options as ToMarkdownOptions,
} from 'mdast-util-to-markdown';
import { Nodes } from 'mdast';

/* mdast */
import {
  directiveFromMarkdown,
  directiveToMarkdown,
} from 'mdast-util-directive';

import {
  gfmTaskListItemFromMarkdown,
  gfmTaskListItemToMarkdown,
} from 'mdast-util-gfm-task-list-item';
import { gfmTableFromMarkdown, gfmTableToMarkdown } from 'mdast-util-gfm-table';
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough';
import { Options, Value, fromMarkdown } from 'mdast-util-from-markdown';
import { Extension } from 'micromark-util-types';

export const convertMdastToMarkdown = (
  tree: Nodes,
  extraExtensions: ToMarkdownOptions[] = [],
) => {
  const childMarkdown = toMarkdown(tree, {
    extensions: [...defaultToMarkdownExtensions, ...extraExtensions],
    bullet: '-',
    unsafe: [
      {
        character: '<',
        inConstruct: [
          'phrasing',
          'paragraph',
          'mdxJsxFlowElement',
          'mdxJsxTextElement',
          'containerDirective',
          'tableCell',
        ],
      },
      {
        character: ':',
        inConstruct: ['phrasing', 'paragraph', 'mdxJsxFlowElement'],
      },
    ],
  });
  return childMarkdown;
};

export const convertMarkdownToMdast = (
  theMarkDown: Value,
  syntaxExtensions: Extension[],
  extraExtensions: NonNullable<Options['mdastExtensions']> = [],
) => {
  const theChildMDast = fromMarkdown(theMarkDown, {
    // Ensure ~~strikethrough~~ tokens are parsed as GFM delete nodes.
    extensions: [...syntaxExtensions, gfmStrikethrough()],
    mdastExtensions: [
      commentFromMarkdown,
      mdxJsxFromMarkdown(),
      directiveFromMarkdown(),
      gfmStrikethroughFromMarkdown(),
      gfmTaskListItemFromMarkdown(),
      gfmTableFromMarkdown(),
      highlightMarkFromMarkdown,
      mathFromMarkdown(),
      ...extraExtensions,
    ],
  });
  return theChildMDast;
};

/**
 * Convenient list of extensions supported in our editor
 * when you add a plugin, add the appropriate extensions here
 *
 * Callers parse the result again with convertMarkdownToMdast, which needs the matching
 * extension, or the content is lost. Footnotes are left out because a reference that is
 * parsed without its definition turns into plain text.
 */
export const defaultToMarkdownExtensions = [
  directiveToMarkdown(),
  mdxJsxToMarkdown(),
  gfmStrikethroughToMarkdown(),
  highlightMarkToMarkdown,
  mathToMarkdown(),
  frontmatterToMarkdown('yaml'),
  gfmTaskListItemToMarkdown(),
  gfmTableToMarkdown(),
];
