import { types } from 'node:util';
import { createFsFromVolume, Volume } from 'memfs';
import { PickedFolders } from './pickedFolders';
import { fenceWrites } from './writeFence';
import { StorageNotOwnedError } from './writerLock';

it('routes a frozen file system and fences its frozen methods', async () => {
  const volume = new Volume();
  const source = createFsFromVolume(volume);
  Object.freeze(source.promises);
  Object.freeze(source);
  const files = fenceWrites(new PickedFolders().route(source));
  await files.promises.writeFile('/lesson', 'saved');
  expect(volume.readFileSync('/lesson', 'utf8')).toBe('saved');
  await expect(
    files.promises.writeFile('/inBrowser/a', 'blocked'),
  ).rejects.toBeInstanceOf(StorageNotOwnedError);
  await expect(
    files.promises.readFile('/localFileSystem/1/a'),
  ).rejects.toMatchObject({ code: 'ENOENT' });
});

it('wraps the promise methods even when only the methods are frozen', async () => {
  const source = createFsFromVolume(new Volume());
  Object.freeze(source.promises);
  const files = fenceWrites(source);
  await files.promises.writeFile('/lesson', 'saved');
  expect(await files.promises.readFile('/lesson', 'utf8')).toBe('saved');
  await new PickedFolders()
    .route(source)
    .promises.writeFile('/lesson', 'changed');
  expect(await files.promises.readFile('/lesson', 'utf8')).toBe('changed');
});

it('forwards the live ZenFS module namespace through both layers', () => {
  // The test transform would otherwise turn the namespace into an ordinary object.
  const load = process
    .getBuiltinModule('node:module')
    .createRequire(__filename);
  const { fs }: typeof import('@zenfs/core') = load('@zenfs/core');
  expect(types.isModuleNamespaceObject(fs)).toBe(true);
  const files = fenceWrites(new PickedFolders().route(fs));
  expect(Reflect.get(Reflect.get(files, 'realpath'), 'native')).toBe(
    Reflect.get(fs.realpath, 'native'),
  );
  expect(Reflect.ownKeys(files)).toEqual(Reflect.ownKeys(fs));
  expect(Object.keys(files.promises)).toEqual(Object.keys(fs.promises));
  expect(Symbol.toStringTag in files).toBe(true);
  expect(Reflect.get(files, Symbol.toStringTag)).toBe('Module');
  expect(Object.getOwnPropertyDescriptor(files, 'promises')?.configurable).toBe(
    true,
  );
});

it('reads changing keys and calls methods on their original receiver', () => {
  const source = createFsFromVolume(new Volume());
  const mounted = Symbol('mounted');
  const method = Symbol('method');
  Object.defineProperty(source, method, {
    value() {
      return this;
    },
  });
  Object.defineProperty(source.promises, method, {
    value() {
      return this;
    },
  });
  const files = fenceWrites(new PickedFolders().route(source));
  expect(Reflect.get(files, method).call(files)).toBe(source);
  expect(Reflect.get(files.promises, method)()).toBe(source.promises);
  Reflect.set(source, mounted, 'first');
  expect(mounted in files).toBe(true);
  expect(Reflect.ownKeys(files)).toContain(mounted);
  Reflect.set(source, mounted, 'second');
  expect(Reflect.get(files, mounted)).toBe('second');
  Reflect.deleteProperty(source, mounted);
  expect(mounted in files).toBe(false);
});

it('keeps the current promise namespace when the source replaces it', async () => {
  const source = createFsFromVolume(new Volume());
  const files = fenceWrites(source);
  const replacement = createFsFromVolume(new Volume());
  Reflect.set(source, 'promises', replacement.promises);
  await files.promises.writeFile('/lesson', 'saved');
  expect(replacement.readFileSync('/lesson', 'utf8')).toBe('saved');
});
