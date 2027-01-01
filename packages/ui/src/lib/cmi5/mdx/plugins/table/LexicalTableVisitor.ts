import { tableDefaults } from '../../../../styles/theme/tables';
import * as Mdast from 'mdast';
import { hasImplicitHeading } from './tableGrid';
import { TableNode, $isTableNode } from './TableNode';
import { escapeCellBreaks } from '../html/attributeWhitespace';
import { cellToHastOptions } from './cellContents';
import { joinLines, tableClass, type TableCaption } from './methods';
import { LexicalExportVisitor } from '@mdxeditor/editor';
import { toHast } from 'mdast-util-to-hast';
import { toHtml, type Options } from 'hast-util-to-html';
import type { Element, ElementContent } from 'hast';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';

const toHtmlOptions: Options = {
  allowDangerousHtml: true,
  // The MDX parser cannot read `<br>` or `<img>` without the slash.
  closeSelfClosing: true,
};

/** Converts the content of a cell or a caption. */
const contentToHast = (content: Mdast.PhrasingContent[]) =>
  content
    .flatMap((child) => {
      const result = toHast(child, cellToHastOptions);
      // A handler that returns text and character references produces a root.
      return result.type === 'root' ? result.children : [result];
    })
    .filter((child) => child.type !== 'doctype' && child.type !== 'mdxjsEsm');

const captionToHast = ({ style, children }: TableCaption): ElementContent => ({
  type: 'raw',
  value: joinLines(
    toHtml(
      {
        type: 'element',
        tagName: 'caption',
        properties: { style },
        children: contentToHast(children),
      },
      toHtmlOptions,
    ),
  ),
});

/**
 * Manually converts a Table Row Mdast node to a HAST <tr> element
 * preserving styles and structure.
 */
function rowToHast(
  row: Mdast.TableRow,
  tagName: 'td' | 'th',
  heading: boolean,
): Element {
  return {
    type: 'element',
    tagName: 'tr',
    properties: {},
    children: row.children.map((cell) => {
      // 1. Extract style and text-align from our custom data storage
      let style = cell.data?.hProperties?.['style'] as string | undefined;
      const textAlign = (cell.data?.hProperties as any)?.['data-text-align'] as
        | string
        | undefined;
      const properties: Element['properties'] = {};
      if (cell.data?.colSpan !== undefined)
        properties['colSpan'] = cell.data.colSpan;
      if (cell.data?.rowSpan !== undefined)
        properties['rowSpan'] = cell.data.rowSpan;
      if (cell.data?.scope) properties['scope'] = cell.data.scope;

      // Strip transparent background-color so it doesn't override CSS stripe rules in the player
      if (style) {
        style =
          style
            .replace(/background-color:\s*transparent\s*;?/i, '')
            .trim()
            .replace(/;$/, '')
            .trim() || undefined;
      }

      // Merge text-align into the style string so it round-trips through HTML
      const styleWithAlign = [
        style,
        // The import reads no other alignment.
        textAlign && /^(left|center|right)$/i.test(textAlign)
          ? `text-align: ${textAlign}`
          : undefined,
      ]
        .filter(Boolean)
        .join('; ');

      if (styleWithAlign) {
        properties['style'] = styleWithAlign;
      }

      // 3. Create the TH/TD element
      return {
        type: 'element',
        tagName: heading ? 'th' : (cell.data?.tag ?? tagName),
        properties: properties,
        children: contentToHast(cell.children),
      };
    }),
  };
}

export const LexicalTableVisitor: LexicalExportVisitor<TableNode, Mdast.HTML> =
  {
    testLexicalNode: $isTableNode,
    visitLexicalNode({ actions, mdastParent, lexicalNode }) {
      const mdastNode = lexicalNode.getMdastNode();
      const rows = mdastNode.children;
      const implicitHeading = hasImplicitHeading(rows);

      if (rows.length === 0) return;

      // --- MANUAL HAST CONSTRUCTION ---

      const tableChildren: ElementContent[] = [];

      const caption = mdastNode.data?.caption;
      if (caption) tableChildren.push(captionToHast(caption));

      let section: Element | undefined;
      rows.forEach((row, index) => {
        const heading = implicitHeading && index === 0;
        const tagName = heading
          ? 'thead'
          : (row.data?.section ??
            (index === 0 &&
            !row.children.some((cell) => cell.data?.tag === 'td')
              ? 'thead'
              : 'tbody'));
        if (
          !section ||
          section.tagName !== tagName ||
          row.data?.startsSection
        ) {
          section = { type: 'element', tagName, properties: {}, children: [] };
          tableChildren.push(section);
        }
        section.children.push(
          rowToHast(row, tagName === 'thead' ? 'th' : 'td', heading),
        );
      });

      // 3. Build hProperties without contentWidth (don't put it on the <table> element)
      const hProps = { ...(mdastNode.data?.hProperties || {}) } as Record<
        string,
        unknown
      >;
      const contentWidth = hProps['contentWidth'] as
        | ContentWidthEnum
        | undefined;
      delete hProps['contentWidth'];

      // If striped rows are enabled, expose colors as CSS custom properties so
      // the player's :nth-child rules can consume them via var().
      if (hProps['data-striped'] === 'true') {
        // The style of a reopened table still has the colors of its last save.
        const existingStyle = ((hProps['style'] as string) || '')
          .replace(/--stripe-(odd|even):[^;]*(;|$)\s*/g, '')
          .trim();
        const stripeVars = `--stripe-odd: ${hProps['data-stripe-odd'] || tableDefaults.odd}; --stripe-even: ${hProps['data-stripe-even'] || tableDefaults.even};`;
        hProps['style'] = existingStyle
          ? `${existingStyle.replace(/;?$/, ';')} ${stripeVars}`
          : stripeVars;
      }

      // 4. Wrap in Table
      const tableHast: Element = {
        type: 'element',
        tagName: 'table',
        properties: {
          ...hProps,
          className: [tableClass],
          ...(contentWidth !== undefined
            ? { 'data-content-width': contentWidth }
            : {}),
        },
        children: tableChildren,
      };

      // 5. Convert HAST to HTML String
      // Use the same entity spelling in a cell address as on the slide.
      const htmlString = escapeCellBreaks(
        toHtml(tableHast, toHtmlOptions),
      ).replace(/<a\s(?:[^<>"]|"[^"]*")*>/gi, (tag) =>
        tag.replace(/ href="[^"]*"/gi, (href) =>
          href.replace(/&#x26;(?=#?\w+;)/g, '&amp;'),
        ),
      );

      // 6. Append as an HTML node
      actions.appendToParent(mdastParent, {
        type: 'html',
        value: htmlString,
      });
    },
  };
