import { renderHook, waitFor } from '@testing-library/react';
import {
  activeEditor$,
  createActiveEditorSubscription$,
} from '@mdxeditor/editor';
import { imageUploadHandler$ } from '@rapid-cmi5/ui';
import {
  $createParagraphNode,
  $isElementNode,
  $getRoot,
  createEditor,
  DROP_COMMAND,
  PASTE_COMMAND,
} from 'lexical';
import {
  useAssetUploadHandlers,
  useMediaUploadError,
} from '../../../state/course/useUploadFile';
import { imageUploadError$, imageDialogState$, saveImage$ } from './image';
import {
  audioUploadError$,
  audioDialogState$,
  audioUploadHandler$,
  saveAudio$,
} from './audio';
import {
  videoUploadError$,
  videoDialogState$,
  videoUploadHandler$,
  saveVideo$,
} from './video';
import { ImageNode } from './image/ImageNode';
import { AudioNode } from './audio/AudioNode';
import { VideoNode } from './video/VideoNode';

const mockUseRealm = jest.fn();
const mockToast = jest.fn();
const mockSave = jest.fn();
jest.mock('../../../state/course/LessonAssetsContext', () => ({
  useLessonAssets: () => ({ uploadAsset: mockSave }),
}));
jest.mock('@rapid-cmi5/ui', () => ({
  useToaster: () => mockToast,
  useTimeStampUUID: () => ({ generateId: () => 'id' }),
  debugLogError: jest.fn(),
  holdsOneParagraph: () => false,
  imageUploadHandler$: Symbol(),
}));
jest.mock('@mdxeditor/editor', () => ({
  activeEditor$: Symbol(),
  createActiveEditorSubscription$: Symbol(),
  realmPlugin: jest.fn(),
}));
jest.mock('@mdxeditor/gurx', () => ({
  useRealm: () => mockUseRealm(),
  Cell: (value: unknown, init: unknown) => ({ value, init }),
  Signal: (init: unknown) => ({ init }),
  Action: jest.fn(),
  withLatestFrom: (...keys: unknown[]) => keys,
}));
jest.mock('./image/ImageEditor', () => ({}));
jest.mock('./image/ImageDialog', () => ({}));
jest.mock('./image/EditImageToolbar', () => ({}));
jest.mock('./image/ImagePlaceholder', () => ({}));
jest.mock('./image/LexicalImageVisitor', () => ({}));
jest.mock('./image/MdastImageVisitor', () => ({}));
jest.mock('./audio/AudioEditor', () => ({}));
jest.mock('./audio/AudioDialog', () => ({}));
jest.mock('./audio/EditAudioToolbar', () => ({}));
jest.mock('./audio/AudioPlaceholder', () => ({}));
jest.mock('./audio/LexicalAudioVisitor', () => ({}));
jest.mock('./audio/MdastAudioVisitor', () => ({}));
jest.mock('./video/VideoEditor', () => ({}));
jest.mock('./video/VideoDialog', () => ({}));
jest.mock('./video/EditVideoToolbar', () => ({}));
jest.mock('./video/VideoPlaceholder', () => ({}));
jest.mock('./video/LexicalVideoVisitor', () => ({}));
jest.mock('./video/MdastVideoVisitor', () => ({}));

const media = [
  {
    type: 'image',
    error: imageUploadError$,
    state: imageDialogState$,
    save: saveImage$,
    handler: imageUploadHandler$,
  },
  {
    type: 'audio',
    error: audioUploadError$,
    state: audioDialogState$,
    save: saveAudio$,
    handler: audioUploadHandler$,
  },
  {
    type: 'video',
    error: videoUploadError$,
    state: videoDialogState$,
    save: saveVideo$,
    handler: videoUploadHandler$,
  },
] as const;

function files(name: string) {
  const file = new File(['data'], name);
  return { length: 1, item: () => file, 0: file };
}

// The project mocks Gurx, so drive its save subscriptions with a real Lexical editor.
function setup(plugin: (typeof media)[number]) {
  const editor = createEditor({ nodes: [ImageNode, AudioNode, VideoNode] });
  editor.update(() => $getRoot().append($createParagraphNode()).selectEnd(), {
    discrete: true,
  });
  const { result } = renderHook(useAssetUploadHandlers);
  const values = new Map<unknown, unknown>([
    [activeEditor$, editor],
    [plugin.handler, result.current[plugin.type]],
    [plugin.state, { type: 'new' }],
  ]);
  const listeners = new Map<unknown, (value: unknown) => void>();
  function initialize(key: unknown) {
    if (
      key &&
      typeof key === 'object' &&
      'init' in key &&
      typeof key.init === 'function'
    )
      key.init(realm);
  }
  const realm = {
    getValue: (key: unknown) => values.get(key),
    pipe: (key: unknown, keys: unknown[]) => ({ key, keys }),
    sub(
      node: { key?: unknown; keys?: unknown[] },
      callback: (args: unknown) => void,
    ) {
      const { key, keys } = node;
      if (keys)
        listeners.set(key, (value) =>
          callback([value, ...keys.map(realm.getValue)]),
        );
      else listeners.set(node, callback);
      return () => listeners.delete(node);
    },
    pub(key: unknown, value: unknown) {
      if (
        key === createActiveEditorSubscription$ &&
        typeof value === 'function'
      ) {
        value(editor);
        return;
      }
      if (!listeners.has(key) && !values.has(key)) initialize(key);
      values.set(key, value);
      listeners.get(key)?.(value);
    },
  };
  initialize(plugin.state);
  mockUseRealm.mockReturnValue(realm);
  renderHook(() => useMediaUploadError(plugin.error));
  return {
    editor,
    save: (value: unknown) => listeners.get(plugin.save)?.(value),
    state: () => values.get(plugin.state),
    changeEditor: () => values.set(activeEditor$, null),
    open: (state: unknown) => values.set(plugin.state, state),
    setUpload: (upload: (file: File) => Promise<string>) =>
      values.set(plugin.handler, upload),
    nodes: () =>
      editor.getEditorState().read(() =>
        $getRoot()
          .getChildren()
          .flatMap((node) =>
            $isElementNode(node) ? node.getChildren() : [node],
          )
          .filter(
            (node) =>
              node instanceof AudioNode ||
              node instanceof VideoNode ||
              node instanceof ImageNode,
          )
          .map((node) => ({ key: node.getKey(), src: node.getSrc() })),
      ),
  };
}
beforeEach(() => {
  jest.clearAllMocks();
  mockSave.mockReset();
});

describe.each(media)('$type uploads', (plugin) => {
  it.each(['empty', 'write', 'read', 'rejection'])(
    'keeps the old node and reports one %s failure',
    async (failure) => {
      const view = setup(plugin);
      view.save({ src: 'old' });
      await waitFor(() => expect(view.nodes()).toHaveLength(1));
      const old = view.nodes();
      const edit = {
        type: 'editing',
        nodeKey: old[0].key,
        initialValues: { src: 'old' },
      };
      view.open(edit);
      if (failure === 'empty') mockSave.mockResolvedValueOnce('');
      if (failure === 'write')
        mockSave.mockRejectedValueOnce(new Error('Disk full'));
      if (failure === 'read')
        jest
          .spyOn(FileReader.prototype, 'readAsArrayBuffer')
          .mockImplementationOnce(function (this: FileReader) {
            this.dispatchEvent(new ProgressEvent('error'));
          });
      if (failure === 'rejection')
        view.setUpload(async () => {
          throw new Error('Failed');
        });
      view.save({ file: files('replacement') });
      await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: 'error',
          message: expect.stringContaining('replacement'),
        }),
      );
      expect(view.state()).toBe(edit);
      expect(view.nodes()).toEqual(old);
      if (failure === 'read') expect(mockSave).not.toHaveBeenCalled();
      view.setUpload(async () => 'new');
      view.save({ file: files('replacement') });
      await waitFor(() =>
        expect(view.nodes()).toEqual([{ ...old[0], src: 'new' }]),
      );
    },
  );
});

afterEach(() => jest.restoreAllMocks());

it.each(media.slice(1))(
  'keeps the $type dialog open on a failed caption',
  async (plugin) => {
    const view = setup(plugin);
    mockSave
      .mockResolvedValueOnce('saved')
      .mockRejectedValueOnce(new Error('Disk full'));
    view.save({ file: files('movie'), captionFile: files('words.vtt') });
    await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('words.vtt'),
      }),
    );
    expect(view.state()).toEqual({ type: 'new' });
    expect(view.nodes()).toEqual([]);
  },
);

it.each(['paste', 'drop'])('skips a failed image %s', async (action) => {
  const view = setup(media[0]);
  mockSave.mockRejectedValueOnce(new Error('Disk full'));
  const items = [
    { type: 'image/png', kind: 'file', getAsFile: () => files('paste.png')[0] },
  ];
  const event = new Event(action);
  Object.defineProperty(
    event,
    action === 'paste' ? 'clipboardData' : 'dataTransfer',
    { value: { items } },
  );
  if (action === 'paste')
    view.editor.dispatchCommand(PASTE_COMMAND, event as ClipboardEvent);
  else view.editor.dispatchCommand(DROP_COMMAND, event as DragEvent);
  await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));
  expect(view.nodes()).toEqual([]);
});

it.each(['paste', 'drop'])(
  'names every refused image of one %s in a single message',
  async (action) => {
    const view = setup(media[0]);
    view.setUpload(async ({ name }) => {
      if (name !== 'second.png') throw new Error('Refused');
      return name;
    });
    const items = ['first.png', 'second.png', 'third.png'].map((name) => ({
      type: 'image/png',
      kind: 'file',
      getAsFile: () => files(name)[0],
    }));
    const event = new Event(action);
    Object.defineProperty(
      event,
      action === 'paste' ? 'clipboardData' : 'dataTransfer',
      { value: { items } },
    );
    if (action === 'paste')
      view.editor.dispatchCommand(PASTE_COMMAND, event as ClipboardEvent);
    else view.editor.dispatchCommand(DROP_COMMAND, event as DragEvent);
    await waitFor(() =>
      expect(view.nodes().map(({ src }) => src)).toEqual(['second.png']),
    );
    expect(mockToast.mock.calls).toEqual([
      [
        {
          message: 'Failed to upload first.png, third.png. Please try again.',
          severity: 'error',
        },
      ],
    ]);
  },
);

function delayedUpload() {
  let finish: (src: string) => void;
  const pending = new Promise<string>((resolve) => {
    finish = resolve;
  });
  return {
    pending,
    upload: jest.fn(() => pending),
    finish: (src: string) => finish(src),
  };
}

describe.each(media)('pending $type uploads', (plugin) => {
  it('writes and inserts once on double submit', async () => {
    const view = setup(plugin);
    const slow = delayedUpload();
    view.setUpload(slow.upload);
    view.save({ file: files('first') });
    view.save({ file: files('second') });
    slow.finish('saved');
    await waitFor(() =>
      expect(view.nodes().map((node) => node.src)).toEqual(['saved']),
    );
    expect(slow.upload).toHaveBeenCalledTimes(1);
  });

  it('ignores a cancelled upload after a new dialog opens', async () => {
    const view = setup(plugin);
    const first = delayedUpload();
    view.setUpload(first.upload);
    view.save({ file: files('first') });
    view.open({ type: 'inactive' });
    const next = { type: 'new' };
    view.open(next);
    const second = delayedUpload();
    view.setUpload(second.upload);
    view.save({ file: files('second') });
    first.finish('cancelled');
    await first.pending;
    expect(view.state()).toBe(next);
    view.save({ file: files('duplicate') });
    second.finish('saved');
    await waitFor(() =>
      expect(view.nodes().map((node) => node.src)).toEqual(['saved']),
    );
    expect(second.upload).toHaveBeenCalledTimes(1);
  });

  it('leaves the new editor alone when the active editor changes', async () => {
    const view = setup(plugin);
    const slow = delayedUpload();
    view.setUpload(slow.upload);
    view.save({ file: files('first') });
    view.changeEditor();
    slow.finish('stale');
    await slow.pending;
    expect(view.state()).toEqual({ type: 'new' });
    expect(view.nodes()).toEqual([]);
  });
});

it.each(media.slice(1))(
  'ignores a late $type caption after Cancel',
  async (plugin) => {
    const view = setup(plugin);
    const slow = delayedUpload();
    view.setUpload(slow.upload);
    view.save({ src: 'existing', captionFile: files('words.vtt') });
    view.open({ type: 'inactive' });
    slow.finish('words.vtt');
    await slow.pending;
    await Promise.resolve();
    expect(view.nodes()).toEqual([]);
    expect(view.state()).toEqual({ type: 'inactive' });
  },
);
