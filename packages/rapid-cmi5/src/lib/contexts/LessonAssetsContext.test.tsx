import { renderHook } from '@testing-library/react';
import {
  CurrentLessonAssetsContextProvider,
  useLessonAssets,
} from './LessonAssetsContext';

const mockCourse = { currentAuPath: 'lesson', currentSlideIndex: 0 };
const mockRepo = { repoAccessObject: { repoName: 'course' } };
const mockFs = { blobImageFile: jest.fn(), listDirectoryFiles: jest.fn() };

jest.mock('react-redux', () => ({
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({ courseBuilder: mockCourse, repoManager: mockRepo }),
}));
jest.mock(
  '../design-tools/course-builder/GitViewer/utils/gitFsInstance',
  () => ({
    getFsInstance: () => mockFs,
  }),
);
jest.mock('../design-tools/course-builder/GitViewer/session/GitContext', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return {
    GitContext: createContext({
      handleStageFile: jest.fn(),
    }),
  };
});

it('keeps loaders stable and ignores an image read that finishes after a slide change', async () => {
  const { result, rerender } = renderHook(() => useLessonAssets(), {
    wrapper: CurrentLessonAssetsContextProvider,
  });
  const { getAllAssets, getLocalFileBlobUrl } = result.current;
  rerender();
  expect(result.current.getAllAssets).toBe(getAllAssets);
  expect(result.current.getLocalFileBlobUrl).toBe(getLocalFileBlobUrl);

  let finish!: (blob: Blob) => void;
  mockFs.blobImageFile.mockReturnValueOnce(
    new Promise<Blob>((resolve) => {
      finish = resolve;
    }),
  );
  const pending = getLocalFileBlobUrl('image.png');
  mockCourse.currentSlideIndex++;
  rerender();
  expect(result.current.getLocalFileBlobUrl).not.toBe(getLocalFileBlobUrl);
  finish(new Blob());
  await expect(pending).resolves.toBeNull();

  mockCourse.currentAuPath = 'next';
  rerender();
  expect(result.current.getAllAssets).not.toBe(getAllAssets);
  await result.current.getAllAssets('image');
  expect(mockFs.listDirectoryFiles).toHaveBeenCalledWith(
    mockRepo.repoAccessObject,
    'next/Assets/Images',
  );
});
