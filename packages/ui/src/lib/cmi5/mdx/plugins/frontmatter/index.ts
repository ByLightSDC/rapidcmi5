import {
  addImportVisitor$,
  MdastImportVisitor,
  realmPlugin,
  UnrecognizedMarkdownConstructError,
} from '@mdxeditor/editor';
import yaml, { YAMLException } from 'js-yaml';
import * as Mdast from 'mdast';
import { getSelfReferenceError } from '../write-check/selfReference';

/**
 * Tells why the frontmatter editor of MDXEditor cannot show this YAML. It must
 * read the text in the same way as that editor, which throws while it renders.
 */
function getFrontmatterError(text: string): string | undefined {
  if (!text) return undefined;
  try {
    const value = yaml.load(text);
    return value === null || value === undefined
      ? 'it has no entries'
      : // The message goes on in a sentence that has its own full stop.
        getSelfReferenceError(value)?.replace(/\.$/, '');
  } catch (error) {
    if (!(error instanceof YAMLException)) return String(error);
    // The mark counts from zero, and the opening fence is the line before it.
    return error.mark
      ? `${error.reason} (line ${error.mark.line + 2})`
      : error.reason;
  }
}

const MdastFrontmatterCheckVisitor: MdastImportVisitor<Mdast.Yaml> = {
  testNode: 'yaml',
  // This runs before the visitor of frontmatterPlugin.
  priority: 1,
  visitNode({ mdastNode, actions }) {
    const error = getFrontmatterError(mdastNode.value);
    if (error) {
      throw new UnrecognizedMarkdownConstructError(
        `The frontmatter of this slide cannot be read: ${error}`,
      );
    }
    actions.nextVisitor();
  },
};

/**
 * Reports frontmatter that frontmatterPlugin cannot show as an import error.
 * The editor then keeps the text of the slide and offers source mode, where
 * otherwise the whole editor would crash. Use it together with that plugin.
 */
export const frontmatterCheckPlugin = realmPlugin({
  init(realm) {
    realm.pub(addImportVisitor$, MdastFrontmatterCheckVisitor);
  },
});
