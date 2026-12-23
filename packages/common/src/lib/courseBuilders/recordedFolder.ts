/**
 * Finds the course folder that a slide path of RC5.yaml starts with. The folder
 * on disk can have another name, for example in a checkout.
 *
 * The files are paths inside the course folder. The result is the part of the
 * slide path before the longest ending that is one of the files. It is empty
 * when the whole path is a file, and undefined when no ending is one or when the
 * input is not a path and a list of paths.
 *
 * @internal
 */
export function findRecordedFolder(
  slidePath: string,
  files: readonly string[],
): string | undefined {
  const isText = (value: unknown) => typeof value === 'string';
  if (!isText(slidePath) || !Array.isArray(files) || !files.every(isText)) {
    return undefined;
  }

  const withSlashes = (path: string) => path.replace(/\\/g, '/');
  const known = new Set(files.map(withSlashes));
  const parts = withSlashes(slidePath).split('/');
  const start = parts.findIndex((_, index) =>
    known.has(parts.slice(index).join('/')),
  );
  return start === -1 ? undefined : parts.slice(0, start).join('/');
}
