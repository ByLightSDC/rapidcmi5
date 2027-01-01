import { useContext, useRef, useState } from 'react';
import { useSelector, useStore } from 'react-redux';
import { isEqual } from 'lodash';
import { defaultEmptySlide, defaultTheme } from '@rapid-cmi5/ui';
import {
  getScenarioDirectives,
  type CourseAU,
  type LessonDraft,
} from '@rapid-cmi5/cmi5-build-common';
import { RC5Context } from './RC5Context';
import {
  changeSuggestedLessons,
  openSlide,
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

// Opening a lesson clears empty lab fields. Saving a placeholder fills them with empty strings.
const lessonFields = (lesson: CourseAU) => ({
  ...lesson,
  teamSSOEnabled: !!lesson.teamSSOEnabled,
  rangeosScenarioName: lesson.rangeosScenarioName || undefined,
  rangeosScenarioUUID: lesson.rangeosScenarioUUID || undefined,
  promptClassId: lesson.promptClassId,
});

interface AppliedGroup {
  returnTo?: string;
  lessons: CourseAU[];
  starter?: CourseAU;
  blockIndex: number;
}

function unchanged(
  { lessons, starter, blockIndex }: AppliedGroup,
  blocks: RootState['courseBuilder']['courseData']['blocks'],
) {
  const block = blocks[blockIndex];
  return (
    !!block &&
    (!!starter || block.aus.length > lessons.length) &&
    lessons.every((lesson) => {
      const current = block.aus.find((au) => au.dirPath === lesson.dirPath);
      return current && isEqual(lessonFields(lesson), lessonFields(current));
    }) &&
    (!starter || !block.aus.some((au) => au.dirPath === starter.dirPath))
  );
}

export function useApplyLesson() {
  const store = useStore<RootState>();
  const { saveSlide, getUnsavedFieldMessage } = useContext(RC5Context);
  const repo = useSelector(currentRepoAccessObjectSel);
  const opened = useSelector(
    (state: RootState) => state.courseBuilder.courseSource,
  );
  const blocks = useSelector(
    (state: RootState) => state.courseBuilder.courseData.blocks,
  );
  const [groups, setGroups] = useState<AppliedGroup[]>([]);
  const applied = groups.at(-1)?.lessons[0];
  const clearApplied = () => setGroups([]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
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
  const applyMany = (
    selection: { draft: LessonDraft; kept: number[] }[],
    done: (lessons: CourseAU[]) => void,
    starter?: CourseAU,
    before?: (string | undefined)[],
  ) =>
    step(async () => {
      const {
        courseData,
        courseSource: source,
        currentBlockIndex: blockIndex,
      } = store.getState().courseBuilder;
      if (
        !repo ||
        !source ||
        !selection.length ||
        !courseData.blocks[blockIndex]
      )
        throw new AuthorError(changed);
      const original = courseData.blocks[blockIndex].aus;
      const replace =
        starter &&
        original.length === 1 &&
        isEqual(lessonFields(original[0]), lessonFields(starter)) &&
        starter.slides.length === 1 &&
        starter.slides[0].slideTitle === defaultEmptySlide.slideTitle &&
        starter.slides[0].content?.trim() === defaultEmptySlide.content
          ? original[0]
          : undefined;
      const names = new Set(
        courseData.blocks.flatMap((b) =>
          b.aus.filter((a) => a !== replace).map((a) => slugifyPath(a.auName)),
        ),
      );
      for (const { draft, kept } of selection) {
        const slug = slugifyPath(draft.outline.title);
        if (!kept.length)
          throw new AuthorError('Keep at least one slide in every lesson.');
        if (!slug || names.has(slug))
          throw new AuthorError(
            'Choose a different lesson title. This name is already in use or cannot be saved.',
          );
        names.add(slug);
      }
      let next = courseData;
      const lessons: CourseAU[] = [];
      for (const { draft, kept } of selection) {
        next = await createLesson({
          r: repo,
          fsInstance: getFsInstance(),
          courseData: next,
          blockIndex,
          coursePath: source.basePath,
          auName: draft.outline.title,
          defaultLessonTheme: defaultTheme,
        });
        const added = next.blocks[blockIndex].aus.at(-1);
        if (!added) throw new AuthorError(changed);
        lessons.push(fillLesson(added, draft, kept));
      }
      const now = store.getState().courseBuilder;
      if (
        now.courseSource !== source ||
        now.courseData !== courseData ||
        isCourseLoading(store.getState())
      )
        throw new AuthorError(changed);
      const at = lessons.map((_, i) => {
        const nextPath = before?.[i];
        if (replace) return 0;
        const position = nextPath
          ? original.findIndex((au) => au.dirPath === nextPath)
          : original.length;
        return position < 0 ? original.length : position;
      });
      const returnTo = openSlide(store.getState())?.filepath;
      store.dispatch(
        changeSuggestedLessons({
          blockIndex,
          add: lessons,
          remove: replace ? [replace] : [],
          at,
        }),
      );
      setGroups((old) => [
        ...old,
        { returnTo, lessons, starter: replace, blockIndex },
      ]);
      done(lessons);
    });
  const apply = (draft: LessonDraft, kept: number[], done: () => void) =>
    applyMany([{ draft, kept }], done);
  const undo = (done: () => void, first = applied) =>
    step(async () => {
      const group = groups.find((g) => g.lessons[0] === first);
      if (
        !group ||
        !unchanged(group, store.getState().courseBuilder.courseData.blocks)
      )
        throw new AuthorError(
          'The applied lesson has changed. Undo would lose those changes.',
        );
      const { lessons, starter, returnTo, blockIndex } = group;
      store.dispatch(
        changeSuggestedLessons({
          blockIndex,
          add: starter ? [starter] : [],
          remove: lessons,
          at: [0],
          returnTo,
        }),
      );
      setGroups((old) => old.filter((g) => g !== group));
      done();
    });
  return {
    applied,
    clearApplied,
    undoable: groups
      .filter((group) => unchanged(group, blocks))
      .map((group) => group.lessons),
    apply,
    applyMany,
    undo,
    busy,
    problem,
    setProblem,
  };
}
