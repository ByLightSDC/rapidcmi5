import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { act, render, screen } from '@testing-library/react';
import { ImageEditor } from './ImageEditor';

const mockPreview = jest.fn<Promise<string>, [string]>();
jest.mock('@mdxeditor/gurx', () => ({
  useCellValues: () => [null, false, mockPreview, true],
}));
jest.mock('@mdxeditor/editor', () => ({}));
jest.mock('./index', () => ({}));
jest.mock('./ImageNode', () => ({}));
jest.mock('./ImageResizer', () => ({}));
jest.mock('../link/RC5LinkEditor', () => ({}));
jest.mock('./styles/image-plugin.module.css', () => ({}));
jest.mock('../../../../state/course/LessonAssetsContext', () => ({
  useLessonAssets: () => ({}),
}));
jest.mock('@rapid-cmi5/ui', () => ({
  BROKEN_IMG_URI: 'broken.png',
  imgCache: { read: (url: string) => url },
  getImageLayout: () => ({}),
  useTimeStampUUID: () => ({ generateId: jest.fn() }),
}));

const originalRevoke = URL.revokeObjectURL;
const revoked: string[] = [];
beforeEach(() => {
  revoked.length = 0;
  URL.revokeObjectURL = (url) => revoked.push(url);
  mockPreview.mockReset();
});

afterEach(() => {
  URL.revokeObjectURL = originalRevoke;
});

function editor(src: string, id?: string) {
  return (
    <LexicalComposer
      initialConfig={{
        namespace: 'image',
        onError: (error) => {
          throw error;
        },
      }}
    >
      <ImageEditor
        nodeKey="image"
        alt="Preview"
        src={src}
        id={id}
        width="inherit"
        height="inherit"
        rest={[]}
      />
    </LexicalComposer>
  );
}

it('provides an overlay target for a picture with a source and an empty id', async () => {
  mockPreview.mockResolvedValueOnce('blob:lake');
  render(editor('./lake.png', ''));
  await screen.findByAltText('Preview');
  expect(document.getElementById('image-labels-')).toBeTruthy();
});

it('omits the overlay target for a picture without a source', async () => {
  render(editor('', 'lake'));
  await screen.findByAltText('Preview');
  expect(document.getElementById('image-labels-lake')).toBeNull();
});

it('discards and releases a late preview while keeping the current one until unmount', async () => {
  let finish: (url: string) => void;
  mockPreview
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce('blob:new');
  const view = render(editor('./old.png'));
  await act(async () => {
    view.rerender(editor('./new.png'));
  });
  await act(async () => finish('blob:old'));
  expect(screen.getByAltText('Preview').getAttribute('src')).toBe('blob:new');
  expect(revoked).toEqual(['blob:old']);
  view.unmount();
  expect(revoked).toEqual(['blob:old', 'blob:new']);
});

it('hides and releases the old preview during replacement', async () => {
  let finish: (url: string) => void;
  mockPreview.mockResolvedValueOnce('blob:old').mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const view = render(editor('./old.png'));
  await screen.findByAltText('Preview');
  view.rerender(editor('./new.png'));
  expect(screen.queryByAltText('Preview')).toBeNull();
  expect(revoked).toEqual(['blob:old']);
  view.unmount();
  await act(async () => finish('blob:late'));
  expect(revoked).toEqual(['blob:old', 'blob:late']);
});

it('keeps the current preview when an earlier request fails', async () => {
  let fail: (error: Error) => void;
  mockPreview
    .mockReturnValueOnce(
      new Promise((resolve, reject) => {
        fail = reject;
      }),
    )
    .mockResolvedValueOnce('blob:new');
  const view = render(editor('./old.png'));
  view.rerender(editor('./new.png'));
  await screen.findByAltText('Preview');
  await act(async () => fail(new Error('unavailable')));
  expect(screen.getByAltText('Preview').getAttribute('src')).toBe('blob:new');
});

it('shows the broken image when loading fails', async () => {
  mockPreview.mockRejectedValue(new Error('unavailable'));
  await act(async () => {
    render(editor('./missing.png'));
  });
  expect(screen.getByAltText('Preview').getAttribute('src')).toBe('broken.png');
});

it('leaves an existing source URL owned by the caller', async () => {
  mockPreview.mockResolvedValue('blob:original');
  const view = render(editor('blob:original'));
  await screen.findByAltText('Preview');
  view.unmount();
  expect(revoked).toEqual([]);
});
