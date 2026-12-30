import type { FileSystemObject } from './fileSystem';

/**
 * A bundle can freeze both module namespaces. A proxy of a frozen property
 * must return its exact value, so expose the live properties on an empty target.
 */
function liveView<T extends object>(
  source: () => T,
  get: (source: T, key: PropertyKey) => unknown,
): T {
  return new Proxy<T>(Object.create(null), {
    get: (_, key) => get(source(), key),
    getPrototypeOf: () => Reflect.getPrototypeOf(source()),
    has: (_, key) => Reflect.has(source(), key),
    ownKeys: () => Reflect.ownKeys(source()),
    getOwnPropertyDescriptor(_, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(source(), key);
      return descriptor && { ...descriptor, configurable: true };
    },
    set: (_, key, value) => Reflect.set(source(), key, value),
    deleteProperty: (_, key) => Reflect.deleteProperty(source(), key),
  });
}

/** Keep namespace methods on their original receiver while routing promise calls. */
export function fileSystemView(
  fs: FileSystemObject,
  getMethod: (
    target: FileSystemObject['promises'],
    method: PropertyKey,
  ) => unknown,
): FileSystemObject {
  const promises = liveView(() => fs.promises, getMethod);
  return liveView(
    () => fs,
    (source, key) => {
      if (key === 'promises') return promises;
      const value = Reflect.get(source, key);
      if (typeof value !== 'function') return value;
      // Binding would drop properties such as realpath.native.
      return new Proxy(value, {
        apply: (method, _, args) => Reflect.apply(method, source, args),
      });
    },
  );
}
