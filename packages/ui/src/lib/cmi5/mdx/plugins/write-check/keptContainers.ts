import { syntaxExtensions$, toMarkdownExtensions$ } from '@mdxeditor/editor';
import type { Realm } from '@mdxeditor/gurx';
import type { Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { type Handle, type Options, toMarkdown } from 'mdast-util-to-markdown';
import { withLineFeeds } from '../../util/lineFeeds';
import type { slideMarkdownOptions } from './index';

/**
 * Whether the editor escapes a bracket that has no escape. Such a bracket is
 * plain text only while the slide has no footnote or address with its name.
 */
function addsBracketEscape(written: string, spelling: string) {
  // A backslash can have an escape of its own, so the signs are read in pairs.
  const count = (text: string) =>
    (text.match(/\\[\\[]/g) ?? []).filter((sign) => sign === '\\[').length;
  return count(written) > count(spelling);
}

/**
 * Keeps how the author spelled a container block, such as tabs without blank
 * lines between them. The editor writes each block of a slide again. A block
 * gets its loaded spelling back only while the editor would write the same for
 * it as for the loaded block, so an edit inside a block is always written.
 */
export function keepContainers(
  realm: Realm,
  getOptions: () => ReturnType<typeof slideMarkdownOptions>,
) {
  /** The loaded spelling by the one of the editor, or null when two differ. */
  let spellings: ReadonlyMap<string, string | null> = new Map();

  const containerDirective: Handle = (node, parent, state, info) => {
    const write = realm
      .getValue(toMarkdownExtensions$)
      .map(({ handlers }) => handlers?.['containerDirective'])
      .reverse()
      .find((handle) => handle && handle !== containerDirective);
    if (!write) throw new Error('The editor cannot write a container block.');
    const written = write(node, parent, state, info);
    return (parent?.type === 'root' && spellings.get(written)) || written;
  };
  const extension: Options = { handlers: { containerDirective } };

  const readSpellings = (text: string) => {
    const { mdastExtensions, write } = getOptions();
    const parse = (part: string) =>
      fromMarkdown(part, {
        extensions: realm.getValue(syntaxExtensions$),
        mdastExtensions,
      });
    const found = new Map<string, string | null>();
    const writeRoot = (root: Root) => toMarkdown(root, write).trimEnd();
    for (const node of parse(text).children) {
      const { start, end } = node.position ?? {};
      // An indented block could become part of a list that is put before it.
      if (node.type !== 'containerDirective' || start?.column !== 1) continue;
      const spelling = text.slice(start.offset, end?.offset);
      const written = writeRoot({ type: 'root', children: [node] });
      const known = found.get(written);
      // The block has to mean the same alone and to end before other text. One
      // without its last line or with references to the slide does not. A
      // bracket that needs an escape could get a meaning from the slide.
      if (
        !addsBracketEscape(written, spelling) &&
        writeRoot(parse(`${spelling}\n\nEnd`)) === `${written}\n\nEnd` &&
        (known === undefined || known === spelling)
      )
        found.set(written, spelling);
      else found.set(written, null);
    }
    return found;
  };

  return {
    extension,
    /** Takes the spellings of a text that the editor starts to load. */
    read(text: string) {
      // While a text is read, each block is written as the editor writes it.
      spellings = new Map();
      if (!text.includes(':::')) return;
      try {
        spellings = readSpellings(withLineFeeds(text));
      } catch {
        // The load that follows reports a text that cannot be read or written.
      }
    },
  };
}
