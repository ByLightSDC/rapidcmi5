import { load } from 'js-yaml';

/**
 * Tells which header of a slide refers to itself, as a sentence for the author.
 * The frontmatter editor of MDXEditor copies every value, so one without an end
 * stops it. The text is read with the parser of that editor.
 */
export function getSelfReferenceError(yaml: string): string | undefined {
  // The values around the current one, each with the header that holds it.
  const around = new Map<object, string | undefined>();
  // A value can be used many times, but has to be searched only once.
  const searched = new Set<object>();

  const search = (value: unknown, header?: string): string | undefined => {
    if (typeof value !== 'object' || value === null) return undefined;
    if (around.has(value)) {
      // The whole frontmatter has no header, so the one that refers to it counts.
      const name = around.get(value) ?? header;
      const subject = name === undefined ? 'A header' : `The header "${name}"`;
      return `${subject} refers to itself, so its value has no end. Write the value without this reference.`;
    }
    if (searched.has(value)) return undefined;
    around.set(value, header);
    for (const [key, item] of Object.entries(value)) {
      const error = search(item, Array.isArray(value) ? header : key);
      if (error) return error;
    }
    around.delete(value);
    searched.add(value);
    return undefined;
  };
  return search(load(yaml));
}
