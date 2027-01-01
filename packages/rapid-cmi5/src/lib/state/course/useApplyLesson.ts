import { useContext, useRef, useState } from 'react';
import { useSelector, useStore } from 'react-redux';
import { isEqual } from 'lodash';
import { defaultTheme } from '@rapid-cmi5/ui';
import {
  getScenarioDirectives,
  type CourseAU,
  type LessonDraft,
} from '@rapid-cmi5/cmi5-build-common';
import { RC5Context } from './RC5Context';
import {
  appendLesson,
  openSlide,
  removeCourseAu,
  isCourseLoading,
  courseClosedMessage,
} from '../store/courseBuilderReducer';
import { currentRepoAccessObjectSel } from '../store/repoManagerReducer';
import type { RootState } from '../store/store';
import { AuthorError } from '../../services/course/authorError';
import { runExclusiveSave } from '../../services/course/exclusiveSave';
import {
  createLesson,
  slugifyPath,
} from '../../services/course/useCourseOperationsUtils';
import { getFsInstance } from '../../services/storage/gitFsInstance';
import { runProjectWork } from '../../services/storage/projectWork';

const changed =
  'The course has changed. Check it before applying the lesson again.';

function fillLesson(lesson: CourseAU, draft: LessonDraft, kept: number[]) {
  const paths = new Set<string>();
  const slides = kept.map((index) => {
    const { title, markdown } = draft.slides[index];
    if (!markdown) throw new AuthorError('This slide is not ready yet.');
    const base = lesson.dirPath + '/' + (slugifyPath(title) || 'slide');
    let filepath = base + '.md';
    for (let n = 1; paths.has(filepath); n++) filepath = base + '-' + n + '.md';
    paths.add(filepath);
    return { slideTitle: title, content: markdown, filepath };
  });
  const lab = slides.flatMap((slide) =>
    getScenarioDirectives(slide.content),
  )[0];
  return {
    ...lesson,
    slides,
    rangeosScenarioName: lab?.name,
    rangeosScenarioUUID: lab?.uuid,
    promptClassId: lab?.promptClass,
    teamSSOEnabled: false,
  };
}

export function useApplyLesson() {
  const store = useStore<RootState>();
  const { saveSlide, getUnsavedFieldMessage } = useContext(RC5Context);
  const repo = useSelector(currentRepoAccessObjectSel);
  const opened = useSelector(
    (state: RootState) => state.courseBuilder.courseSource,
  );
  const [applied, setApplied] = useState<CourseAU>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const returnTo = useRef<string>();
  const step = async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem('');
    try {
      if (
        !repo ||
        courseClosedMessage(store.getState()) ||
        isCourseLoading(store.getState())
      )
        throw new AuthorError(changed);
      if (!saveSlide(true) || getUnsavedFieldMessage())
        throw new AuthorError('Finish editing the slide first.');
      await runProjectWork(repo, () =>
        runExclusiveSave(() => {
          if (opened !== store.getState().courseBuilder.courseSource)
            throw new AuthorError(changed);
          return work();
        }),
      );
    } catch (error) {
      setProblem(
        error instanceof AuthorError
          ? error.message
          : 'The lesson could not be changed. Your suggestion is still here.',
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const apply = (draft: LessonDraft, kept: number[], done: () => void) =>
    step(async () => {
      const {
        courseData,
        courseSource: source,
        currentBlockIndex: blockIndex,
      } = store.getState().courseBuilder;
      if (!repo || !source || !kept.length || !courseData.blocks[blockIndex])
        throw new AuthorError(changed);
      const auName = draft.outline.title;
      const slug = slugifyPath(auName);
      if (
        !slug ||
        courseData.blocks.some((b) =>
          b.aus.some((a) => slugifyPath(a.auName) === slug),
        )
      )
        throw new AuthorError(
          'Choose a different lesson title. This name is already in use or cannot be saved.',
        );
      const next = await createLesson({
        r: repo,
        fsInstance: getFsInstance(),
        courseData,
        blockIndex,
        coursePath: source.basePath,
        auName,
        defaultLessonTheme: defaultTheme,
      });
      const added = next?.blocks[blockIndex].aus.at(-1);
      const now = store.getState().courseBuilder;
      if (
        !added ||
        now.courseSource !== source ||
        now.courseData !== courseData ||
        isCourseLoading(store.getState())
      )
        throw new AuthorError(changed);
      const lesson = fillLesson(added, draft, kept);
      returnTo.current = openSlide(store.getState())?.filepath;
      store.dispatch(appendLesson({ blockIndex, lesson }));
      setApplied(lesson);
      done();
    });
  const undo = (done: () => void) =>
    step(async () => {
      const { blocks } = store.getState().courseBuilder.courseData;
      if (applied)
        for (const [blockIndex, block] of blocks.entries()) {
          const lessonIndex = block.aus.findIndex(
            (au) => au.dirPath === applied.dirPath,
          );
          const match = block.aus[lessonIndex];
          if (!match || block.aus.length < 2 || !isEqual(applied, match))
            continue;
          store.dispatch(
            removeCourseAu({
              blockIndex,
              lessonIndex,
              undoAddition: true,
              returnTo: returnTo.current,
            }),
          );
          setApplied(undefined);
          done();
          return;
        }
      throw new AuthorError(
        'The applied lesson has changed. Undo would lose those changes.',
      );
    });
  return { applied, setApplied, apply, undo, busy, problem, setProblem };
}
