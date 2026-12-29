/**
 * Returns the default export of a CommonJS package. Some bundlers follow the rules of
 * Node for an ES module that imports one, and hand over all its exports instead.
 */
export function defaultExport<T extends object>(
  imported: T | { default: T },
): T {
  return hasDefault(imported) ? imported.default : imported;
}

function hasDefault<T extends object>(
  imported: T | { default: T },
): imported is { default: T } {
  return 'default' in imported;
}
