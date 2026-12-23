import { File } from 'node:buffer';

type Entry = Folder | { bytes: Uint8Array; modified: number };
type Folder = Map<string, Entry>;
type Call =
  | 'createWritable'
  | 'write'
  | 'close'
  | 'getFileHandle'
  | 'getDirectoryHandle'
  | 'removeEntry';

const notFound = () => new DOMException('Not found', 'NotFoundError');
const otherKind = () => new DOMException('Other kind', 'TypeMismatchError');

/**
 * A picked folder as Chromium shows it, for tests in a page without any. Its
 * handles find their entry by path each time, a write takes effect when it is
 * closed, and only one writer may have a file open.
 */
export class TestFolder {
  readonly root: Folder = new Map();
  /** The entries that are on the disk and that the browser does not list. */
  readonly hidden = new Set<string>();
  permission: PermissionState = 'granted';
  /** Whether the folder was moved away, or its drive is not connected. */
  isMissing = false;
  /** Whether the browser never answers for the folder. */
  isSilent = false;
  /** The options that the last writer was opened with. */
  writerOptions?: FileSystemCreateWritableOptions;
  private readonly writers = new Set<string>();
  private clock = 1000;

  /** Runs before each call, and refuses it by throwing or holds it by waiting. */
  before: (call: Call, path: string) => unknown = () => undefined;
  /** Runs after a write took effect and before the call returns. */
  afterClose: (path: string) => unknown = () => undefined;

  constructor(
    readonly name = 'course',
    private readonly ignoresCase = false,
  ) {}

  private key(folder: Folder, name: string) {
    if (!this.ignoresCase) return name;
    const same = (key: string) => key.toLowerCase() === name.toLowerCase();
    return [...folder.keys()].find(same) ?? name;
  }

  private find(path: string): Entry {
    let entry: Entry = this.root;
    for (const part of path.split('/').filter(Boolean)) {
      if (!(entry instanceof Map)) throw otherKind();
      const next: Entry | undefined = entry.get(this.key(entry, part));
      if (!next) throw notFound();
      entry = next;
    }
    return entry;
  }

  private folder(path: string): Folder {
    const entry = this.find(path);
    if (!(entry instanceof Map)) throw otherKind();
    return entry;
  }

  /** Writes a file as another program does. */
  put(path: string, content: string | Uint8Array) {
    const parts = path.split('/');
    const name = parts.pop() ?? '';
    let folder = this.root;
    for (const part of parts) {
      const next = folder.get(part) ?? new Map();
      if (!(next instanceof Map)) throw otherKind();
      folder.set(part, next);
      folder = next;
    }
    folder.set(this.key(folder, name), {
      bytes: new Uint8Array(Buffer.from(content)),
      modified: this.clock++,
    });
  }

  text(path: string) {
    const entry = this.find(path);
    if (entry instanceof Map) throw otherKind();
    return Buffer.from(entry.bytes).toString();
  }

  /** The paths of all files, also the hidden ones. */
  files(folder = this.root, prefix = ''): string[] {
    return [...folder].flatMap(([name, entry]) =>
      entry instanceof Map
        ? this.files(entry, `${prefix}${name}/`)
        : prefix + name,
    );
  }

  handle(path = ''): FileSystemDirectoryHandle {
    const child = (name: string) => (path ? `${path}/${name}` : name);
    const checkName = (name: string) => {
      if (['', '.', '..'].includes(name) || /[/\\]/.test(name))
        throw new TypeError('Name is not allowed.');
    };
    const handle = {
      kind: 'directory',
      name: path.split('/').pop() || this.name,
      queryPermission: async () =>
        this.isSilent
          ? new Promise<PermissionState>(() => undefined)
          : this.permission,
      // A permission to read does not let the editor save.
      requestPermission: async ({ mode }: { mode: string }) =>
        mode === 'readwrite' ? this.permission : 'prompt',
      isSameEntry: async (other: unknown) =>
        this.isSilent
          ? new Promise<boolean>(() => undefined)
          : Object.is(Reflect.get(Object(other), 'folder'), this) &&
            Reflect.get(Object(other), 'path') === path,
      folder: this,
      path,
      getDirectoryHandle: async (
        name: string,
        options?: FileSystemGetDirectoryOptions,
      ) => {
        checkName(name);
        await this.before('getDirectoryHandle', child(name));
        const folder = this.folder(path);
        if (!folder.has(this.key(folder, name)) && options?.create)
          folder.set(name, new Map());
        if (this.hidden.has(child(name))) throw notFound();
        this.folder(child(name));
        return this.handle(child(name));
      },
      getFileHandle: async (
        name: string,
        options?: FileSystemGetFileOptions,
      ) => {
        checkName(name);
        await this.before('getFileHandle', child(name));
        const folder = this.folder(path);
        if (!folder.has(this.key(folder, name)) && options?.create)
          this.put(child(name), '');
        if (this.hidden.has(child(name))) throw notFound();
        if (this.find(child(name)) instanceof Map) throw otherKind();
        return this.fileHandle(child(name));
      },
      removeEntry: async (name: string, options?: FileSystemRemoveOptions) => {
        await this.before('removeEntry', child(name));
        const folder = this.folder(path);
        const key = this.key(folder, name);
        const entry = folder.get(key);
        if (!entry) throw notFound();
        if (entry instanceof Map && entry.size > 0 && !options?.recursive)
          throw new DOMException('Not empty', 'InvalidModificationError');
        folder.delete(key);
      },
      keys: async function* (this: void) {
        for (const name of list()) yield name;
      },
    };
    const list = () => {
      if (this.isMissing) throw notFound();
      return [...this.folder(path).keys()].filter(
        (name) => !this.hidden.has(child(name)),
      );
    };
    return handle as unknown as FileSystemDirectoryHandle;
  }

  private fileHandle(path: string) {
    return {
      kind: 'file',
      name: path.split('/').pop(),
      getFile: async () => {
        const entry = this.find(path);
        if (entry instanceof Map) throw otherKind();
        return new File([entry.bytes], path, { lastModified: entry.modified });
      },
      createWritable: async (options?: FileSystemCreateWritableOptions) => {
        this.writerOptions = options;
        await this.before('createWritable', path);
        if (this.writers.has(path))
          throw new DOMException('In use', 'NoModificationAllowedError');
        this.writers.add(path);
        let written = new Uint8Array();
        return {
          write: async (data: Uint8Array<ArrayBuffer> | Blob | string) => {
            const isBlob = typeof data === 'object' && 'arrayBuffer' in data;
            const content = isBlob
              ? new Uint8Array(await data.arrayBuffer())
              : data;
            const bytes = new Uint8Array(Buffer.from(content));
            // A write that is refused can have stored a part.
            written = bytes.slice(0, 1);
            await this.before('write', path);
            written = bytes.slice();
          },
          close: async () => {
            await this.before('close', path);
            this.writers.delete(path);
            this.put(path, written);
            await this.afterClose(path);
          },
          abort: async () => {
            this.writers.delete(path);
          },
        };
      },
    };
  }
}
