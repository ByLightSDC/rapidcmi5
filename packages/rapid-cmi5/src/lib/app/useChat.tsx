import {
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { useToaster } from '@rapid-cmi5/ui';
import {
  LessonBar,
  LessonPage,
  SuggestedLessons,
} from '../features/assistant/LessonReview';
import { useRC5Prompts } from '../state/dialogs/useRC5Prompts';
import { useConversationKey, useLesson } from '../features/assistant/useLesson';
import type { CourseEntry } from '../features/assistant/useLessonFlow';
import { AssistantChat } from '../features/assistant/AssistantChat';
import { SuggestedSlide } from '../features/assistant/SuggestedSlide';
import { RC5Context } from '../state/course/RC5Context';
import { useCourseData } from '../state/course/useCourseData';
import {
  currentAu,
  currentBlock,
  currentSlideNum,
  isCourseLoading,
  navigateSlide,
  openSlide,
  openSlideMark,
} from '../state/store/courseBuilderReducer';
import type { RootState } from '../state/store/store';
import type { HostOptions } from './hostOptions';
import { SuggestionBar } from './SuggestionBar';
import { slideKeyOf } from './useSuggestedEdit';
import type { WorkspaceFrameProps } from './WorkspaceFrame';

interface ChatParts {
  host: Pick<HostOptions, 'ai' | 'assistant' | 'suggestedEdit' | 'settings'>;
  isSlideShown: boolean;
  /** Goes to the view of the slides. The author can be asked about unsaved text first. */
  showSlides: () => Promise<'moved' | 'stayed' | 'asking'>;
}

/** The chat beside the open project, and the bar that decides about its edits. */
export function useChat({
  host: { ai, settings, assistant, suggestedEdit: edit = null },
  isSlideShown,
  showSlides,
}: ChatParts): {
  frame: Pick<WorkspaceFrameProps, 'chat' | 'suggestionBar'>;
  /** Lies over the slide while a suggestion waits there. */
  suggestedSlide: ReactNode;
  suggestedLessons?: {
    rows: ReactNode;
    onOpenSlide: () => void;
    reviewing: boolean;
    appliedPath?: string;
  };
} {
  const writing = useLesson();
  const course = useSelector(
    (state: RootState) => state.courseBuilder.courseData.courseTitle,
  );
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const notify = useToaster();
  const { promptCreateCourse } = useRC5Prompts();
  const { saveSlide, setPendingLesson, courseStart, setCourseStart } =
    useContext(RC5Context);
  const { changeLesson } = useCourseData();
  const block = useSelector(currentBlock);
  const lesson = useSelector(currentAu);
  const slide = useSelector(currentSlideNum);
  const mark = useSelector(openSlideMark);
  const shown = useSelector(openSlide);
  const source = useSelector(
    (state: RootState) => state.courseBuilder.courseSource,
  );

  const courseId = useSelector(
    (state: RootState) => state.courseBuilder.courseData.courseId,
  );
  const renamedFrom = useSelector(
    (state: RootState) => state.courseBuilder.renamedFrom,
  );
  const courseKey = useConversationKey(source, renamedFrom);
  const earlierCourse = useRef(courseKey);
  const pending = writing.course.pending
    ? 'suggested lessons for “' + (course || 'New course') + '”'
    : writing.plan
      ? 'suggested lesson “' + (writing.plan.title.trim() || 'New lesson') + '”'
      : undefined;
  useLayoutEffect(() => {
    if (earlierCourse.current !== courseKey) {
      writing.close();
      writing.course.close();
      earlierCourse.current = courseKey;
    }
  }, [courseKey, writing]);
  useLayoutEffect(() => {
    if (!assistant) return;
    const tell = (name?: string) => {
      setPendingLesson?.(name);
      assistant.pendingLesson?.(name).catch(() =>
        notify({
          severity: 'warning',
          message: 'The close message could not show the lesson title.',
        }),
      );
    };
    tell(pending);
    return () => tell();
  }, [assistant, pending, setPendingLesson, notify]);

  const [isOpen, setIsOpen] = useState(false);
  const transfer = useRef<typeof writing.course.items>();
  const [start, setStart] = useState<CourseEntry & { key: number }>();
  const loading = useSelector(isCourseLoading);
  useLayoutEffect(() => {
    if (start && start.key !== courseKey) setStart(undefined);
    if (
      loading ||
      !assistant ||
      !source ||
      !courseStart ||
      courseId !== courseStart.id
    )
      return;
    const first = store.getState().courseBuilder.courseData.blocks[0]?.aus[0];
    if (!first || first.auName !== courseStart.lesson) return;
    setStart({
      key: courseKey,
      request: courseStart.request,
      starter: first,
      items: courseStart.request ? transfer.current : undefined,
    });
    transfer.current = undefined;
    setIsOpen(true);
    setCourseStart?.(undefined);
  }, [
    assistant,
    courseId,
    courseKey,
    courseStart,
    loading,
    setCourseStart,
    source,
    start,
    store,
  ]);
  const [isWorking, setIsWorking] = useState(false);
  // AI Tools stands at the same place.
  if (isOpen && ai.open) setIsOpen(false);

  const [wantedId, setWantedId] = useState<string>();
  const forgetWanted = useCallback(() => setWantedId(undefined), []);

  // While AI Tools is open, its card decides about the edit.
  const isDecidedHere =
    isSlideShown && !ai.open && edit?.slideKey === slideKeyOf(source, shown);
  const [seen, setSeen] = useState<{ id: string; changes: number }>();
  const waitingId =
    isDecidedHere && edit?.state === 'waiting' ? edit.id : undefined;
  const noteSeen = useCallback(
    (changes: number) =>
      setSeen(waitingId === undefined ? undefined : { id: waitingId, changes }),
    [waitingId],
  );
  // What was seen before a visit to another slide is not on the screen now.
  if (seen && seen.id !== waitingId) setSeen(undefined);
  const isWanted = edit !== null && edit.id === wantedId;

  const leftAt = useRef<number>();
  const noteLeft = useCallback((top: number) => {
    leftAt.current = top;
  }, []);
  useLayoutEffect(() => {
    const top = leftAt.current;
    leftAt.current = undefined;
    if (top === undefined || edit?.state !== 'applied') return;
    // The author goes on where the new words were, and not where the slide was
    // before the suggestion came.
    const slide = document.querySelector('.mdxeditor-diff-source-wrapper');
    if (slide) slide.scrollTop = top;
  });

  const openPlace = () => {
    if (!edit) return;
    setWantedId(edit.id);
    const { place } = edit;
    if (place.block !== block || place.lesson !== lesson)
      changeLesson(place.block, place.lesson, place.slide);
    else if (place.slide !== slide && saveSlide())
      dispatch(navigateSlide(place.slide));
  };
  const showEdit = () => {
    if (isSlideShown) return openPlace();
    showSlides().then(
      (result) => {
        if (result === 'moved') openPlace();
      },
      (error: unknown) => {
        console.error('The slide could not be opened.', error);
        notify({
          message: 'The slide could not be opened.',
          severity: 'error',
        });
      },
    );
  };

  const run = writing.course;
  const review = run.selected ? run.view(run.selected.lesson) : writing;
  const reviewing = review.selected !== undefined && isSlideShown && !ai.open;
  const { show } = writing;
  const select = run.select;
  useLayoutEffect(() => {
    show(undefined);
    select(undefined);
  }, [mark, show, select, isSlideShown]);
  const suggestions = run.items.flatMap((item, index) =>
    item.draft &&
    !item.applied &&
    !item.declined &&
    run.view(index).finished.length
      ? [index]
      : [],
  );
  const suggestedLessons = assistant && {
    reviewing,
    appliedPath: writing.applied?.dirPath,
    rows: run.stage ? (
      suggestions.map((i, k) => (
        <SuggestedLessons key={i} lesson={run.view(i)} heading={k === 0} />
      ))
    ) : (
      <SuggestedLessons lesson={writing} />
    ),
    onOpenSlide: () => {
      show(undefined);
      select(undefined);
    },
  };
  const suggestedSlide = reviewing ? (
    <LessonPage lesson={review} />
  ) : (
    edit &&
    waitingId !== undefined && (
      <SuggestedSlide
        key={edit.id}
        path={shown?.filepath ?? ''}
        {...edit.compared}
        isWanted={isWanted}
        onShown={noteSeen}
        onLeave={noteLeft}
      />
    )
  );
  const frame: Pick<WorkspaceFrameProps, 'chat' | 'suggestionBar'> = {
    suggestionBar: reviewing ? (
      <LessonBar
        lesson={review}
        course={!!run.stage}
        working={isWorking}
        canApplyWhileWriting={
          run.selected !== undefined && run.selected.lesson !== run.turn?.index
        }
        onChange={() => setIsOpen(true)}
      />
    ) : (
      isSlideShown &&
      !ai.open && (
        <SuggestionBar
          edit={isDecidedHere ? edit : null}
          isWanted={isWanted}
          onShown={forgetWanted}
          changes={seen?.changes}
        />
      )
    ),
    chat: assistant && {
      open: isOpen,
      isWorking,
      toggle: () => {
        if (!isOpen && ai.open) ai.hide();
        setIsOpen(!isOpen);
      },
      content: ({ covers, hasRail }) => (
        <AssistantChat
          key={courseKey}
          api={assistant}
          lesson={writing}
          courseStart={start?.key === courseKey ? start : undefined}
          onNewCourse={(text) => {
            if (saveSlide(true)) {
              transfer.current = run.items;
              promptCreateCourse(text);
            }
          }}
          onShowLesson={(index = writing.finished[0], lessonIndex) => {
            const show = (slide: number) =>
              lessonIndex === undefined
                ? writing.show(slide)
                : select({ lesson: lessonIndex, slide });
            if (covers) setIsOpen(false);
            if (isSlideShown) show(index);
            else
              showSlides()
                .then((result) => {
                  if (result === 'moved') show(index);
                })
                .catch(() =>
                  notify({
                    message: 'The slide could not be opened.',
                    severity: 'error',
                  }),
                );
          }}
          onShowApplied={(filepath) => {
            const open = () => {
              const { blocks } = store.getState().courseBuilder.courseData;
              for (const [b, block] of blocks.entries()) {
                for (const [l, au] of block.aus.entries()) {
                  const index = au.slides.findIndex(
                    (s) => s.filepath === filepath,
                  );
                  if (index < 0) continue;
                  if (covers) setIsOpen(false);
                  changeLesson(b, l, index);
                  return;
                }
              }
              writing.setProblem('This slide is no longer in the course.');
            };
            if (isSlideShown) open();
            else
              showSlides()
                .then((result) => {
                  if (result === 'moved') open();
                })
                .catch(() =>
                  writing.setProblem('The slide could not be opened.'),
                );
          }}
          course={course}
          onLabSettings={() => settings.open('lab-connections')}
          isOpen={isOpen}
          slide={
            isSlideShown ? { mark, key: slideKeyOf(source, shown) } : undefined
          }
          edit={edit}
          onShowEdit={() => {
            if (covers) setIsOpen(false);
            showEdit();
          }}
          onWorkingChange={setIsWorking}
          onHide={covers || !hasRail ? () => setIsOpen(false) : undefined}
        />
      ),
    },
  };
  return { frame, suggestedSlide, suggestedLessons };
}
