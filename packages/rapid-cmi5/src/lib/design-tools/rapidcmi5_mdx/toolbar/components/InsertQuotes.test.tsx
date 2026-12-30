import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { useInsertQuotes } from './InsertQuotes';
import { StorageNotOwnedError } from '../../../../services/storage/writerLock';
import { useAssetUploadHandlers } from '../../../../state/course/useUploadFile';

const mockToast = jest.fn();
const mockSettings = jest.fn();
const mockFocus = jest.fn();
const mockUpload = jest.fn().mockRejectedValue(new Error('Disk full'));

jest.mock('@mdxeditor/gurx', () => ({
  useCellValue: () => ({ update: jest.fn(), focus: mockFocus }),
  useCellValues: () => [[]],
}));
jest.mock('@rapid-cmi5/ui', () => ({
  QuotesSettings: (props: unknown) => {
    mockSettings(props);
    return <div>Quote settings</div>;
  },
  useToaster: () => mockToast,
  debugLogError: jest.fn(),
}));
function QuoteForm() {
  const { selectLayout, form } = useInsertQuotes();
  return (
    <>
      <button onClick={() => selectLayout()}>Quotes</button>
      {form}
    </>
  );
}
jest.mock('../../../../hooks/useSelectionHelper', () => ({
  useSelectionHelper: jest.fn(),
}));
jest.mock('../../../../state/course/LessonAssetsContext', () => ({
  useLessonAssets: () => ({ getAsset: jest.fn(), uploadAsset: mockUpload }),
}));

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

it('keeps quote settings open when the default avatar cannot be written', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    headers: new Map([['content-type', 'image/png']]),
    arrayBuffer: async () => new ArrayBuffer(1),
  });
  const { getByText } = render(<QuoteForm />);
  fireEvent.click(getByText('Quotes'));
  await mockSettings.mock.calls[0][0].handleSubmit({ id: 'quote' }, '');
  expect(mockUpload).toHaveBeenCalled();
  expect(getByText('Quote settings')).toBeTruthy();
  expect(mockFocus).not.toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({ severity: 'error' }),
  );
});

describe('a default avatar answered with status 200', () => {
  /** Applies the quote settings while the avatar comes with the given type. */
  async function applyQuote(contentType: string) {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: new Map([['content-type', contentType]]),
      arrayBuffer: async () => new ArrayBuffer(1),
    });
    mockUpload.mockResolvedValueOnce('./Assets/Images/avatar.png');
    const { getByText, queryByText } = render(<QuoteForm />);
    fireEvent.click(getByText('Quotes'));
    await act(() =>
      mockSettings.mock.calls[0][0].handleSubmit({ id: 'quote' }, ''),
    );
    return {
      uploads: mockUpload.mock.calls.length,
      inserts: mockFocus.mock.calls.length,
      messages: mockToast.mock.calls.map(([{ message }]) => message),
      isOpen: queryByText('Quote settings') !== null,
    };
  }

  afterEach(() => {
    mockUpload.mockReset().mockRejectedValue(new Error('Disk full'));
  });

  it.each(['image', 'image/', 'image/;x'])(
    'is refused when its type is %s',
    async (contentType) => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      expect(await applyQuote(contentType)).toEqual({
        uploads: 0,
        inserts: 0,
        messages: ['Failed to insert quotes. Please try again.'],
        isOpen: true,
      });
    },
  );

  it.each(['image/png; charset=utf-8', 'IMAGE/PNG'])(
    'is inserted when its type is %s',
    async (contentType) => {
      expect(await applyQuote(contentType)).toEqual({
        uploads: 1,
        inserts: 1,
        messages: [],
        isOpen: false,
      });
    },
  );
});

it('says that the storage was lost when an upload fails for that reason', async () => {
  mockUpload.mockRejectedValueOnce(new StorageNotOwnedError());
  const { result } = renderHook(useAssetUploadHandlers);
  await expect(
    result.current.image(new File(['a'], 'avatar.png')),
  ).resolves.toBe('');
  expect(mockToast).toHaveBeenLastCalledWith(
    expect.objectContaining({
      message: expect.stringMatching(/avatar\.png\..*nothing was saved/),
    }),
  );
});

it('reports a failed user upload while preserving the empty path result', async () => {
  const { result } = renderHook(useAssetUploadHandlers);
  await expect(
    result.current.image(new File(['a'], 'avatar.png')),
  ).resolves.toBe('');
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({ severity: 'error' }),
  );
});
