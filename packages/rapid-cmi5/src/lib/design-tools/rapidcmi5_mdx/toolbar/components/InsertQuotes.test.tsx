import { fireEvent, render, renderHook } from '@testing-library/react';
import { InsertQuotes } from './InsertQuotes';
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
jest.mock('./MUIButtonWithTooltip', () => ({
  MUIButtonWithTooltip: (props: { onClick: () => void }) => (
    <button onClick={props.onClick}>Quotes</button>
  ),
}));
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
    arrayBuffer: async () => new ArrayBuffer(1),
  });
  const { getByText } = render(<InsertQuotes />);
  fireEvent.click(getByText('Quotes'));
  await mockSettings.mock.calls[0][0].handleSubmit({ id: 'quote' }, '');
  expect(mockUpload).toHaveBeenCalled();
  expect(getByText('Quote settings')).toBeTruthy();
  expect(mockFocus).not.toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({ severity: 'error' }),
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
