import { act, renderHook, waitFor } from '@testing-library/react';
import { useMediaPreview } from './useMediaPreview';

const file = './Assets/Videos/intro.mp4';

it('keeps web sources and player paths ready without a project read', () => {
  const web = 'https://example.com/intro.mp4';
  const read = () => Promise.reject(new Error('Unexpected project read'));
  const { result } = renderHook(() => [
    useMediaPreview(web, read),
    useMediaPreview(file, null),
    useMediaPreview(undefined, read),
  ]);
  expect(result.current).toEqual([web, file, undefined]);
});

it('releases late and replaced addresses for the same filename in different lessons', async () => {
  const released: string[] = [];
  const revoke = URL.revokeObjectURL;
  URL.revokeObjectURL = (address) => released.push(address);
  try {
    let resolveFirst: (url: string) => void;
    const late = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
    const { result, rerender, unmount } = renderHook(
      (read: () => Promise<string>) => useMediaPreview(file, read),
      { initialProps: () => late },
    );
    expect(result.current).toBeUndefined();
    rerender(() => Promise.resolve('blob:second'));
    await waitFor(() => expect(result.current).toBe('blob:second'));
    await act(async () => {
      resolveFirst('blob:first');
      await late;
    });
    expect(result.current).toBe('blob:second');
    expect(released).toEqual(['blob:first']);
    rerender(() => Promise.resolve('blob:third'));
    expect(result.current).toBeUndefined();
    expect(released).toEqual(['blob:first', 'blob:second']);
    await waitFor(() => expect(result.current).toBe('blob:third'));
    unmount();
    expect(released).toEqual(['blob:first', 'blob:second', 'blob:third']);
  } finally {
    URL.revokeObjectURL = revoke;
  }
});
