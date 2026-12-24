import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { DecompressionStream as NodeDecompressionStream } from 'node:stream/web';

/**
 * Gives the tests of a file the Blob, streams and hashing of Node.js. jsdom has
 * none of them, and those of Node.js follow the same standards as a browser.
 */
export function installNodeFiles() {
  const replacements = {
    Blob: NodeBlob,
    File: NodeFile,
    DecompressionStream: NodeDecompressionStream,
    crypto: webcrypto,
  };
  const originals = Object.keys(replacements).map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );

  beforeAll(() => {
    for (const [name, value] of Object.entries(replacements)) {
      Object.defineProperty(globalThis, name, { value, configurable: true });
    }
  });

  afterAll(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
}
