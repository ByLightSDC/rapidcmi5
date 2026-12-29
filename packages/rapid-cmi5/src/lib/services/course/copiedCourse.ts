import { parseCourseDataYamlForEditor } from '@rapid-cmi5/cmi5-build-common';
import { isNode, isScalar, parse, parseDocument, stringify } from 'yaml';
import { copyCourseId } from '../../shared/courseId';

/**
 * Gives the course file of a copied course a new id, and changes nothing else in
 * its text. A course without an id stays without one, because its first save
 * gives it an id of its own.
 * @returns The text for the copy, or null when the id cannot be changed because
 * the app cannot read the file, or because its text is shared with another field.
 */
export const withCopyId = (bytes: Uint8Array): string | null => {
  try {
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    const { courseId } = parseCourseDataYamlForEditor(text);
    const fields = parse(text);
    // A name or a value can repeat an earlier text, so this looks at the result.
    if ((fields.courseId ?? null) === null) return text;
    const node = parseDocument(text).get('courseId', true);
    if (!isNode(node) || !node.range) return null;

    const [start, end] = node.range;
    const old = text.slice(start, end);
    const newId = copyCourseId(courseId);
    const isPlain = isScalar(node) && node.type === 'PLAIN';
    const isSingle = isScalar(node) && node.type === 'QUOTE_SINGLE';
    const isBlock =
      isScalar(node) &&
      (node.type === 'BLOCK_FOLDED' || node.type === 'BLOCK_LITERAL');
    // The first line of a block has only its mark, and can have a comment.
    const comment = isBlock
      ? old.split(/\r?\n/, 1)[0].replace(/^[|>][-+\d]*/, '')
      : '';
    const written =
      isPlain || isSingle
        ? stringify(newId, {
            lineWidth: 0,
            defaultStringType: isSingle ? 'QUOTE_SINGLE' : 'PLAIN',
          }).trimEnd()
        : JSON.stringify(newId);
    // The text of a block ends with its line ends, which the next field needs.
    const lineEnds = old.slice(old.trimEnd().length);
    const copy =
      text.slice(0, start) + written + comment + lineEnds + text.slice(end);

    // This also compares the fields that the app does not know.
    const expected = { ...fields, courseId: newId };
    return JSON.stringify(parse(copy)) === JSON.stringify(expected)
      ? copy
      : null;
  } catch {
    return null;
  }
};
