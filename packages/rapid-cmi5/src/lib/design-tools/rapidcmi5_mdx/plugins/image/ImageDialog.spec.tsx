import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { withAttribute } from '../mediaContent';
import { ImageDialog } from './ImageDialog';
import type { EditingImageDialogState, SaveImageParameters } from './index';

const attribute = (name: string, value: string) => ({
  type: 'mdxJsxAttribute' as const,
  name,
  value,
});
const layout = [
  attribute('textAlign', 'center'),
  attribute('contentWidth', 'wide'),
];
const rest = [...layout, attribute('style', 'a')];
let mockState: EditingImageDialogState;

beforeEach(() => {
  mockSaveImage.mockClear();
  mockGetAllAssets.mockResolvedValue([]);
  mockGetLocalFileBlobUrl.mockResolvedValue('blob:local');
  URL.createObjectURL = jest.fn(() => 'blob:file');
  URL.revokeObjectURL = jest.fn();
  mockState = {
    type: 'editing',
    nodeKey: 'image',
    initialValues: { src: 'image.png', rest },
  };
});

const { createObjectURL, revokeObjectURL } = URL;
afterEach(() => {
  jest.restoreAllMocks();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
});

const mockSaveImage = jest.fn<void, [SaveImageParameters]>();
jest.mock('./index', () => ({ saveImage$: 'saveImage' }));
jest.mock('@mdxeditor/gurx', () => ({
  // The second value is the dialog that is still uploading, which is none.
  useCellValues: () => [mockState, null],
  usePublisher: (publisher: string) =>
    publisher === 'saveImage' ? mockSaveImage : undefined,
}));
const mockGetAllAssets = jest.fn<Promise<string[]>, []>();
const mockGetLocalFileBlobUrl = jest.fn<Promise<string | null>, [string]>();
jest.mock('../../../../state/course/useUploadFile', () => ({
  useMediaUploadError: jest.fn(),
}));
jest.mock('../../../../state/course/LessonAssetsContext', () => ({
  useLessonAssets: () => ({
    getAllAssets: mockGetAllAssets,
    getLocalFileBlobUrl: mockGetLocalFileBlobUrl,
  }),
}));
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual(
    '../../../../../../../ui/src/lib/inputs/MediaFileInput',
  ),
  ButtonModalMinorUi: ({ children }: { children: ReactNode }) => (
    <button>{children}</button>
  ),
  controlSizes: { icon: 16 },
  ToolButton: ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button onClick={onClick}>{label}</button>
  ),
  debugLog: jest.fn(),
  ComboBoxSelectorUi: ({
    options,
    onSelect,
  }: {
    options: string[];
    onSelect: (value: string) => void;
  }) => (
    <select aria-label="Image" onChange={(e) => onSelect(e.target.value)}>
      {options.map((file) => (
        <option key={file}>{file}</option>
      ))}
    </select>
  ),
  TextFieldMainUi: ({
    label,
    value,
    placeholder,
    onChange,
  }: {
    label: string;
    value: string;
    placeholder?: string;
    onChange: (value: string) => void;
  }) => (
    <input
      aria-label={label}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
  ModalDialog: ({
    children,
    handleAction,
  }: {
    children: ReactNode;
    handleAction: (index: number) => void;
  }) => (
    <>
      {children}
      <button onClick={() => handleAction(1)}>Apply</button>
    </>
  ),
}));

function preview(naturalWidth = 1200, naturalHeight = 800) {
  const image = document.createElement('img');
  Object.defineProperties(image, {
    naturalWidth: { value: naturalWidth },
    naturalHeight: { value: naturalHeight },
  });
  jest.spyOn(window, 'Image').mockReturnValueOnce(image);
  return image;
}

function submit() {
  mockSaveImage.mockClear();
  fireEvent.click(screen.getByText('Apply'));
  return mockSaveImage.mock.calls[0][0];
}

it.each([
  { width: 300, height: undefined },
  { width: undefined, height: 200 },
  { width: 300, height: 100 },
])('keeps $width by $height across two saves', async (dimensions) => {
  mockState.initialValues = { src: 'image.png', ...dimensions };
  const first = preview();
  const dialog = render(<ImageDialog />);
  fireEvent.load(first);
  fireEvent.change(screen.getByLabelText('Alt Text'), {
    target: { value: 'Updated' },
  });
  const saved = submit();
  expect(saved).toMatchObject({ ...dimensions, altText: 'Updated' });

  dialog.unmount();
  const initialValues: SaveImageParameters = JSON.parse(JSON.stringify(saved));
  mockState = { ...mockState, initialValues };
  const reopened = preview();
  await act(async () => {
    render(<ImageDialog />);
  });
  fireEvent.load(reopened);
  expect(submit()).toEqual(saved);
});

it('shows the natural size of a picture without a size, and does not save it', async () => {
  const image = preview();
  await act(async () => {
    render(<ImageDialog />);
  });
  fireEvent.load(image);
  expect(screen.getByLabelText('Width (px)')).toMatchObject({ value: '1200' });
  expect(screen.getByLabelText('Height (px)')).toMatchObject({ value: '800' });
  expect(submit()).toMatchObject({ width: undefined, height: undefined });
});

it('uses the natural ratio for a manual resize', async () => {
  mockState.initialValues.width = 300;
  const image = preview();
  await act(async () => {
    render(<ImageDialog />);
  });
  fireEvent.load(image);
  fireEvent.change(screen.getByLabelText('Width (px)'), {
    target: { value: '600' },
  });
  expect(submit()).toMatchObject({ width: 600, height: 400 });
});

it('keeps a size entered before the preview loaded', async () => {
  const image = preview();
  await act(async () => {
    render(<ImageDialog />);
  });
  fireEvent.change(screen.getByLabelText('Width (px)'), {
    target: { value: '375' },
  });
  fireEvent.load(image);
  expect(submit()).toMatchObject({ width: 375, height: undefined });
});

it('keeps the ratio when typing continues after the preview loads', async () => {
  mockState.initialValues = { src: 'image.png', width: 300, height: 200 };
  const image = preview();
  await act(async () => {
    render(<ImageDialog />);
  });
  const width = screen.getByLabelText('Width (px)');
  fireEvent.change(width, { target: { value: '6' } });
  fireEvent.load(image);
  fireEvent.change(width, { target: { value: '600' } });
  expect(submit()).toMatchObject({ width: 600, height: 400 });
});

it.each([
  ['a percentage', '50%'],
  ['a word', 'auto'],
])('shows %s as a hint and keeps it', async (_kind, width) => {
  mockState.initialValues = { src: 'image.png', width };
  const image = preview();
  await act(async () => {
    render(<ImageDialog />);
  });
  fireEvent.load(image);
  expect(screen.getByLabelText('Width (px)')).toMatchObject({
    value: '',
    placeholder: width,
  });
  expect(submit()).toMatchObject({ width, height: undefined });
});

it('shows no size for a drawing that has none', async () => {
  const image = preview(0, 0);
  await act(async () => {
    render(<ImageDialog />);
  });
  fireEvent.load(image);
  expect(screen.getByLabelText('Width (px)')).toMatchObject({ value: '' });
  expect(screen.getByLabelText('Height (px)')).toMatchObject({ value: '' });
});

describe('after the image is replaced', () => {
  const resizeTo = (value: string) =>
    fireEvent.change(screen.getByLabelText('Width (px)'), {
      target: { value },
    });

  async function open(src = 'image.png') {
    mockState.initialValues = { src, width: 300, height: 200 };
    mockGetAllAssets.mockResolvedValue(['square.png']);
    fireEvent.load(await renderWithPreview());
    return preview(500, 500);
  }

  async function renderWithPreview() {
    const image = preview();
    await act(async () => {
      render(<ImageDialog />);
    });
    return image;
  }

  const upload = () =>
    fireEvent.change(screen.getByLabelText('Replace image'), {
      target: { files: [new File(['image'], 'square.png')] },
    });

  it.each([
    ['only a width', { width: 300 }],
    ['only a height', { height: 200 }],
    ['a ratio of its own', { width: 300, height: 50 }],
    ['a percentage', { width: '50%' }],
    ['no size', {}],
  ])('keeps %s', async (_kind, size) => {
    mockState.initialValues = { src: 'image.png', ...size };
    fireEvent.load(await renderWithPreview());
    const replacement = preview(500, 500);
    upload();
    fireEvent.load(replacement);
    expect(submit()).toMatchObject({
      width: undefined,
      height: undefined,
      ...size,
    });
  });

  it('keeps a size entered before the new image loaded', async () => {
    const replacement = await open();
    upload();
    resizeTo('450');
    fireEvent.load(replacement);
    expect(submit()).toMatchObject({ width: 450, height: 200 });
  });

  it('gives the old shape back when the old image is chosen again', async () => {
    const choose = async (file: string, image: HTMLImageElement) => {
      await act(async () => {
        fireEvent.change(screen.getByLabelText('Image'), {
          target: { value: file },
        });
      });
      fireEvent.load(image);
    };
    const replacement = await open('./Assets/Images/image.png');
    await choose('square.png', replacement);
    expect(submit()).toMatchObject({ width: 300, height: 300 });
    await choose('image.png', preview());
    expect(submit()).toMatchObject({ width: 300, height: 200 });
  });

  it('keeps the size of a picture that is opened next', async () => {
    mockState.initialValues = { src: 'image.png', width: 300, height: 200 };
    const image = preview();
    let dialog: ReturnType<typeof render> | undefined;
    await act(async () => {
      dialog = render(<ImageDialog />);
    });
    fireEvent.load(image);
    const replacement = preview(500, 500);
    upload();
    fireEvent.load(replacement);

    const size = { width: 300, height: 50 };
    mockState = {
      ...mockState,
      initialValues: { src: 'other.png', ...size },
    };
    // The dialog asks for one more picture before it has cleared the old file.
    preview();
    const other = preview();
    await act(async () => {
      dialog?.rerender(<ImageDialog />);
    });
    fireEvent.load(other);
    expect(submit()).toMatchObject(size);
  });

  it('locks the size to the ratio of an uploaded file', async () => {
    const replacement = await open();
    fireEvent.change(screen.getByLabelText('Replace image'), {
      target: { files: [new File(['image'], 'square.png')] },
    });
    expect(replacement.src).toBe('blob:file');
    fireEvent.load(replacement);
    expect(submit()).toMatchObject({ width: 300, height: 300 });
    resizeTo('600');
    expect(submit()).toMatchObject({ width: 600, height: 600 });

    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    cleanup();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:file');
  });

  it('locks the size to the ratio of an image from the list', async () => {
    const replacement = await open();
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Image'), {
        target: { value: 'square.png' },
      });
    });
    expect(mockGetLocalFileBlobUrl).toHaveBeenCalledWith(
      './Assets/Images/square.png',
    );
    expect(replacement.src).toBe('blob:local');
    fireEvent.load(replacement);
    resizeTo('600');
    expect(submit()).toMatchObject({ width: 600, height: 600 });

    cleanup();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });
});

it('ignores a preview loaded after opening a different image', async () => {
  const first = preview();
  const dialog = render(<ImageDialog />);
  mockState = { ...mockState, initialValues: { src: 'other.png', width: 400 } };
  await act(async () => {
    dialog.rerender(<ImageDialog />);
  });
  fireEvent.load(first);
  expect(submit()).toMatchObject({
    src: 'other.png',
    width: 400,
    height: undefined,
  });
});

it.each(['resolve', 'reject'])(
  'ignores a late asset list on %s',
  async (result) => {
    let finish: () => void;
    mockGetAllAssets.mockReturnValue(
      new Promise((resolve, reject) => {
        finish = () =>
          result === 'resolve'
            ? resolve(['stale.png'])
            : reject(new Error('unavailable'));
      }),
    );
    const dialog = render(<ImageDialog />);
    mockState = { ...mockState, initialValues: { src: 'new.png' } };
    mockGetAllAssets.mockResolvedValue(['current.png']);
    dialog.rerender(<ImageDialog />);
    await screen.findByText('current.png');
    await act(async () => finish());
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual(['current.png', 'new.png']);
  },
);

it('clears old asset choices if the current directory is unavailable', async () => {
  mockGetAllAssets.mockResolvedValue(['old.png']);
  const dialog = render(<ImageDialog />);
  await screen.findByText('old.png');
  mockState = { ...mockState, initialValues: { src: 'new.png' } };
  mockGetAllAssets.mockRejectedValue(new Error('unavailable'));
  await act(async () => {
    dialog.rerender(<ImageDialog />);
  });
  expect(screen.queryAllByRole('option')).toHaveLength(0);
});

it('submits no file when the picker is untouched or cleared', async () => {
  await act(async () => {
    render(<ImageDialog />);
  });
  expect(submit().file).toBeUndefined();
  fireEvent.change(screen.getByLabelText('Replace image'), {
    target: { files: [] },
  });
  expect(submit().file).toBeUndefined();
});

it('includes the selected upload in the submission', async () => {
  await act(async () => {
    render(<ImageDialog />);
  });
  const file = new File(['image'], 'replacement.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Replace image'), {
    target: { files: [file] },
  });
  expect(submit().file?.[0]).toBe(file);
});

it('keeps image layout and style when editing alt text', async () => {
  await act(async () => {
    render(<ImageDialog />);
  });
  fireEvent.change(screen.getByLabelText('Alt Text'), {
    target: { value: 'Updated' },
  });
  fireEvent.click(screen.getByText('Apply'));

  expect(mockSaveImage).toHaveBeenCalledWith(
    expect.objectContaining({ altText: 'Updated', rest }),
  );
});

it('replaces only the style attribute', () => {
  expect(withAttribute(rest, 'style', 'b')).toEqual([
    ...layout,
    attribute('style', 'b'),
  ]);
});

it('removes only the style attribute when cleared', () => {
  expect(withAttribute(rest, 'style', '')).toEqual(layout);
});

it.each(['photo.png', 'map.png'])(
  'uses the project image selected in place of local %s',
  async (name) => {
    mockGetAllAssets.mockResolvedValue(['map.png']);
    render(<ImageDialog />);
    await screen.findByText('map.png');
    fireEvent.change(screen.getByLabelText('Replace image'), {
      target: { files: [new File(['photo'], name)] },
    });
    fireEvent.change(screen.getByLabelText('Image'), {
      target: { value: 'map.png' },
    });
    expect(submit()).toMatchObject({
      file: undefined,
      src: './Assets/Images/map.png',
    });
  },
);
