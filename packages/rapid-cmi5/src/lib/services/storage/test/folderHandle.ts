import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';

type Entry = Folder | { bytes: Uint8Array; modified: number };
type Folder = Map<string, Entry>;
type Call =
  | 'createWritable'
  | 'write'
  | 'close'
  | 'getFileHandle'
  | 'getDirectoryHandle'
  | 'removeEntry';

/**
 * The members of a stream that the editor uses. The others, such as seek and
 * truncate, are missing at run time, so a test that needs one adds it here.
 */
type UsedWriter = Pick<
  FileSystemWritableFileStream,
  'write' | 'close' | 'abort'
>;

const contentOf = async (data: FileSystemWriteChunkType) => {
  if (typeof data === 'string')
    return new Uint8Array(new TextEncoder().encode(data));
  if (ArrayBuffer.isView(data))
    return new Uint8Array(
      data.buffer,
      data.byteOffset,
      data.byteLength,
    ).slice();
  if ('arrayBuffer' in data) return new Uint8Array(await data.arrayBuffer());
  if ('type' in data)
    throw new TypeError('The test folder takes only whole content.');
  return new Uint8Array(data.slice(0));
};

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
  /** Whether the browser refuses to compare the folder with another one. */
  refusesCompare = false;
  /** The options that the last writer was opened with. */
  writerOptions?: FileSystemCreateWritableOptions;
  private readonly writers = new Set<string>();
  private clock = 1000;

  /** Runs before each call, and refuses it by throwing or holds it by waiting. */
  before: (call: Call, path: string, isCreation?: boolean) => unknown = () =>
    undefined;
  /** Runs before a file, a part of its content or the names in a folder are read. */
  beforeRead: (call: 'getFile' | 'part' | 'keys', path: string) => unknown =
    () => undefined;
  /** Runs after a write took effect and before the call returns. */
  afterClose: (path: string) => unknown = () => undefined;
  /** Runs after a removal took effect and before the call returns. */
  afterRemove: (path: string) => unknown = () => undefined;

  constructor(
    readonly name = 'course',
    private readonly ignoresCase = false,
  ) {}

  /** Holds the first such call on a path until the test lets it go on. */
  pause(call: Call, path: string, matches: () => boolean = () => true) {
    let resume = () => undefined as void;
    let reach = () => undefined as void;
    const waiting = new Promise<void>((resolve) => (resume = resolve));
    const started = new Promise<void>((resolve) => (reach = resolve));
    const { before } = this;
    let isPaused = false;
    this.before = async (made, at, isCreation) => {
      if (!isPaused && made === call && at === path && matches()) {
        isPaused = true;
        reach();
        await waiting;
      }
      return before(made, at, isCreation);
    };
    return { started, resume };
  }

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
      const key = this.key(folder, part);
      const next = folder.get(key) ?? new Map();
      if (!(next instanceof Map)) throw otherKind();
      folder.set(key, next);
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

  /** The path of another handle, when it belongs to this folder too. */
  private placeOf(other: unknown): string | undefined {
    return Object.is(Reflect.get(Object(other), 'folder'), this)
      ? String(Reflect.get(Object(other), 'path'))
      : undefined;
  }

  /** What the handles of files and of folders have in common. */
  private entry(path: string) {
    return {
      folder: this,
      path,
      queryPermission: async (): Promise<PermissionState> =>
        this.isSilent
          ? new Promise<PermissionState>(() => undefined)
          : this.permission,
      // A permission to read does not let the editor save.
      requestPermission: async ({
        mode,
      }: {
        mode: 'read' | 'readwrite';
      }): Promise<PermissionState> =>
        mode === 'readwrite' ? this.permission : 'prompt',
      isSameEntry: async (other: FileSystemHandle) => {
        if (this.isSilent) return new Promise<boolean>(() => undefined);
        if (this.refusesCompare)
          throw new DOMException('Refused', 'NotReadableError');
        return this.placeOf(other) === path;
      },
    };
  }

  handle(path = ''): FileSystemDirectoryHandle {
    const child = (name: string) => (path ? `${path}/${name}` : name);
    const checkName = (name: string) => {
      if (['', '.', '..'].includes(name) || /[/\\]/.test(name))
        throw new TypeError('Name is not allowed.');
    };
    const handle: FileSystemDirectoryHandle = {
      kind: 'directory',
      name: path.split('/').pop() || this.name,
      ...this.entry(path),
      resolve: async (other) => {
        if (this.isSilent) return new Promise(() => undefined);
        const place = this.placeOf(other);
        const isInside =
          place === path || place?.startsWith(path ? `${path}/` : '');
        return place !== undefined && isInside
          ? place.slice(path.length).split('/').filter(Boolean)
          : null;
      },
      getDirectoryHandle: async (name, options) => {
        checkName(name);
        await this.before('getDirectoryHandle', child(name), !!options?.create);
        const folder = this.folder(path);
        if (!folder.has(this.key(folder, name)) && options?.create)
          folder.set(name, new Map());
        if (this.hidden.has(child(name))) throw notFound();
        this.folder(child(name));
        return this.handle(child(name));
      },
      getFileHandle: async (name, options) => {
        checkName(name);
        await this.before('getFileHandle', child(name), !!options?.create);
        const folder = this.folder(path);
        if (!folder.has(this.key(folder, name)) && options?.create)
          this.put(child(name), '');
        if (this.hidden.has(child(name))) throw notFound();
        if (this.find(child(name)) instanceof Map) throw otherKind();
        return this.fileHandle(child(name));
      },
      removeEntry: async (name, options) => {
        await this.before('removeEntry', child(name), false);
        const folder = this.folder(path);
        const key = this.key(folder, name);
        const entry = folder.get(key);
        if (!entry) throw notFound();
        if (entry instanceof Map && entry.size > 0 && !options?.recursive)
          throw new DOMException('Not empty', 'InvalidModificationError');
        folder.delete(key);
        await this.afterRemove(child(name));
      },
      keys: async function* () {
        yield* await list();
        return undefined;
      },
      values: async function* () {
        for (const name of await list()) yield open(name);
        return undefined;
      },
      entries: async function* () {
        for (const name of await list()) yield [name, open(name)];
        return undefined;
      },
      [Symbol.asyncIterator]: () => handle.entries(),
    };
    const open = (name: string) =>
      this.find(child(name)) instanceof Map
        ? this.handle(child(name))
        : this.fileHandle(child(name));
    const list = async () => {
      await this.beforeRead('keys', path);
      if (this.isMissing) throw notFound();
      return [...this.folder(path).keys()].filter(
        (name) => !this.hidden.has(child(name)),
      );
    };
    return handle;
  }

  private fileHandle(path: string) {
    const handle: FileSystemFileHandle = {
      kind: 'file',
      name: path.split('/').pop() ?? '',
      ...this.entry(path),
      getFile: async () => {
        await this.beforeRead('getFile', path);
        const entry = this.find(path);
        if (entry instanceof Map) throw otherKind();
        const file = new NodeFile([entry.bytes], path, {
          lastModified: entry.modified,
        });
        const { arrayBuffer, slice } = NodeBlob.prototype;
        const inParts = <T extends NodeBlob>(content: T): T =>
          Object.assign(content, {
            arrayBuffer: async () => {
              await this.beforeRead('part', path);
              return arrayBuffer.call(content);
            },
            slice: (start?: number, end?: number) =>
              inParts(slice.call(content, start, end)),
          });
        // Only the path of an uploaded folder is missing, which no store reads.
        return inParts(file) as File;
      },
      createWritable: async (options) => {
        this.writerOptions = options;
        await this.before('createWritable', path, false);
        if (this.writers.has(path))
          throw new DOMException('In use', 'NoModificationAllowedError');
        this.writers.add(path);
        const written: Uint8Array[] = [];
        const writer: UsedWriter = {
          write: async (data) => {
            const bytes = await contentOf(data);
            // A write that is refused can have stored a part.
            const last = written.push(bytes.slice(0, 1)) - 1;
            await this.before('write', path, false);
            written[last] = bytes;
          },
          close: async () => {
            await this.before('close', path, false);
            this.writers.delete(path);
            this.put(path, Buffer.concat(written));
            await this.afterClose(path);
          },
          abort: async () => {
            this.writers.delete(path);
          },
        };
        return writer as FileSystemWritableFileStream;
      },
    };
    return handle;
  }
}
