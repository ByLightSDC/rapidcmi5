/**
 * Reads a value that a build can put in place of `process.env`. A browser has no
 * `process`, so the value is missing there when the build gave none.
 *
 * The caller passes the whole expression, `() => process.env['NAME']`, because a
 * build replaces only that text. A check for `process` would skip a replaced value.
 */
export function readEnv(read: () => string | undefined): string | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}
