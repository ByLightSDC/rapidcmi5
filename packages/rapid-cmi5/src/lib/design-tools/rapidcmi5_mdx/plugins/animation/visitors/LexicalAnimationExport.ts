import { AnimationConfig, debugLog, parseAnimation } from '@rapid-cmi5/ui';
import { Document, isMap, isNode, isSeq, parseDocument, visit } from 'yaml';

/**
 * Inject animations into markdown frontmatter. Only the settings that differ
 * are written, so everything else that the frontmatter holds stays as it is.
 * @param markdown - The markdown content
 * @param animations - Array of animation configs to inject
 * @returns Updated markdown with animations in frontmatter
 */
export function injectAnimationsIntoFrontmatter(
  markdown: string,
  animations: AnimationConfig[],
): string {
  try {
    const [, yaml = '', body = markdown] =
      markdown.match(/^---\s*\n([\s\S]*?)\n---\n?([\s\S]*)$/) ?? [];
    let doc: Document = parseDocument(yaml);
    if (doc.errors.length > 0) throw doc.errors[0];
    const before = JSON.stringify(doc.toJS());

    if (!isMap(doc.contents)) {
      if (animations.length === 0) return markdown;
      doc = new Document({});
    }
    // An entry that is a reference to another one cannot change on its own.
    visit(doc, {
      Alias: () => {
        doc = new Document(doc.toJS(), { aliasDuplicateObjects: false });
        return visit.BREAK;
      },
    });

    const stored = doc.get('animations');
    if (isSeq(stored)) {
      stored.items = mergeAnimations(doc, stored.items, animations);
      if (stored.items.length === 0) doc.delete('animations');
    } else if (animations.length > 0) {
      doc.set('animations', doc.createNode(animations));
    }

    const after = doc.toJS();
    if (JSON.stringify(after) === before) return markdown;
    debugLog('Injected animations into frontmatter:', animations);
    // The frontmatter goes with the last animation when it holds nothing else.
    if (Object.keys(after).length === 0) return body;
    return `---\n${doc.toString()}---\n${body}`;
  } catch (error) {
    console.error('Error injecting animations into frontmatter:', error);
    return markdown;
  }
}

/**
 * Finds the stored entry of each animation. Entries can share an id, so the
 * block of the animation decides first, and then the order of the list.
 */
function matchEntries(
  known: (AnimationConfig | undefined)[],
  animations: AnimationConfig[],
): number[] {
  const matches = animations.map(() => -1);
  const target = ({ directiveId, targetNodeKey }: AnimationConfig) =>
    directiveId ? `directive ${directiveId}` : `key ${targetNodeKey}`;
  for (const sameTarget of [true, false]) {
    animations.forEach((animation, at) => {
      if (matches[at] >= 0) return;
      matches[at] = known.findIndex(
        (entry, index) =>
          entry?.id === animation.id &&
          !matches.includes(index) &&
          (!sameTarget || target(entry) === target(animation)),
      );
    });
  }
  return matches;
}

/**
 * Puts the settings of the animations into the stored entries that they match.
 * An entry that the editor cannot read keeps its place in the list.
 */
function mergeAnimations(
  doc: Document,
  items: unknown[],
  animations: AnimationConfig[],
): unknown[] {
  const values = items.map((item) => (isNode(item) ? item.toJS(doc) : item));
  const known = values.map(parseAnimation);
  const matches = matchEntries(known, animations);

  const written = animations.map((animation, at) => {
    const index = matches[at];
    const item = items[index];
    const node = isMap(item) ? item : doc.createNode({});
    const previous: Record<string, unknown> = { ...known[index] };
    let { targetNodeKey } = animation;
    // Without a directive the key is a setting, and not the key of this session.
    if (known[index]?.directiveId === '') {
      targetNodeKey = known[index].targetNodeKey;
    }
    for (const [name, value] of Object.entries({
      ...animation,
      targetNodeKey,
    })) {
      if (value === previous[name]) continue;
      if (value === undefined) node.delete(name);
      else node.set(name, value);
    }
    return node;
  });

  return items
    .flatMap((item, index) => {
      if (known[index]) return written.splice(0, 1);
      // An empty entry holds no settings to keep.
      return values[index] == null ? [] : [item];
    })
    .concat(written);
}
