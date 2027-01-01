import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { Provider, useDispatch, useSelector } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import {
  Box,
  GlobalStyles,
  Stack,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { ArrowLeft } from 'lucide-react';
import {
  getActivityStatusKey,
  type Rc5Theme,
} from '@rapid-cmi5/cmi5-build-common';
import {
  commonAppReducer,
  commonAppTransReducer,
  ctfReducer,
  CoursePresentationProvider,
  useCoursePresentation,
  LessonSlide,
  type ReaderSession,
  ToolbarButton,
  cssVariables,
  productTokens,
  learnerLayout,
  controlSizes,
  useToaster,
  validateYamlFrontmatter,
} from '@rapid-cmi5/ui';
import {
  LessonFrame,
  LessonResultDialog,
  LessonSummary,
  lessonEntries,
  ResultMessages,
  useReadingSettings,
  useSlideFocus,
} from '@rapid-cmi5/ui/reader';
import {
  dismissResult,
  progressNotificationReducer,
} from '@rapid-cmi5/ui/results';
import { RC5Context } from '../../state/course/RC5Context';
import { useCourseData } from '../../state/course/useCourseData';
import { GitContext } from '../../state/session/GitContext';
import {
  currentRepoAccessObjectSel,
  selectedCoursePathSel,
} from '../../state/store/repoManagerReducer';
import { audioPlugin } from '../../design-tools/rapidcmi5_mdx/plugins/audio';
import { videoPlugin } from '../../design-tools/rapidcmi5_mdx/plugins/video';
import { configuredTheme, packagedTheme, previewAssets } from './assets';
import { focusPreviewButton } from './OpenPreview';
import { previewLab } from './previewLab';
import { previewLessons, visitLesson } from './visit';

type PreviewLesson = ReturnType<typeof previewLessons>[number];
type Visit = ReturnType<typeof visitLesson>;
type Reading = ReturnType<typeof useReadingSettings>;

const readerStyles = (mode: Reading['mode']) => ({
  // The editor baseline changes the browser defaults used by the player.
  ':where([data-reader], [data-reader] *)': {
    '&, &::before, &::after': { boxSizing: 'content-box' },
  },
  // Dialogs, menus and tooltips open in the body. They read the colours of the
  // lesson there, as in the player, and not those of the editor.
  body: {
    ...cssVariables(productTokens, mode),
    // The messages stay above the controls of the slide, as in the player.
    '--rc-message-bottom': `${learnerLayout.footer + learnerLayout.lab.statusHeight + productTokens.space.page}px`,
  },
});

function Summary({
  slides,
  select,
}: {
  slides: ReturnType<typeof lessonEntries>;
  select: (index: number) => void;
}) {
  const main = useRef<HTMLElement>(null);
  useSlideFocus(slides.length, main);
  return (
    <Box
      component="main"
      data-reading-column
      ref={main}
      tabIndex={-1}
      sx={{
        height: '100%',
        containerType: 'inline-size',
        '&:focus': { outline: 'none' },
      }}
    >
      <LessonSummary slides={slides} onSelect={select} />
    </Box>
  );
}

function Reader({
  lesson,
  visit,
  index,
  select,
  title,
  reading,
  assets,
  onError,
}: {
  lesson: PreviewLesson;
  visit: Visit;
  index: number;
  select: (index: number) => void;
  title: string;
  reading: Reading;
  assets: ReaderSession['assets'];
  onError?: ReaderSession['onError'];
}) {
  const { rc5Theme, logoPath } = useCoursePresentation();
  const dispatch = useDispatch();
  const [logo, setLogo] = useState<{ source: string; url: string }>();
  useEffect(() => {
    if (!logoPath || !assets.resolve) return;
    let active = true;
    assets.resolve(logoPath).then(
      (url) => {
        if (active) setLogo({ source: logoPath, url });
      },
      () => {
        if (active) setLogo(undefined);
      },
    );
    return () => {
      active = false;
    };
  }, [logoPath, assets]);
  const unit = useSyncExternalStore(visit.subscribe, visit.get);
  const entries = lessonEntries(lesson.au.slides, unit);
  useLayoutEffect(() => visit.view(index), [visit, index]);
  const session: ReaderSession = {
    lesson: lesson.au,
    unit,
    activeTab: index,
    slideData: lesson.au.slides[index]?.content,
    setActiveTab: select,
    // The author sees what a learner sees after a launch.
    isAuthenticated: true,
    isTestMode: false,
    record: 'known',
    preferences: { mode: reading.mode },
    onError,
    assets,
    lab: previewLab,
    engage: visit.engage,
    dismissResult: (guid, id) =>
      dispatch(dismissResult(getActivityStatusKey(guid, id))),
    omitUnavailable: visit.omitUnavailable,
    getActivityCache: visit.getActivityCache,
    setActivityCache: visit.setActivityCache,
    setProgress: null,
    submitScore: (attempt) => visit.submit(index, attempt),
  };
  if (!entries.length)
    return (
      <Box component="main" sx={{ p: 3 }}>
        This lesson has no slides.
      </Box>
    );
  return (
    <LessonFrame
      lesson={lesson.au}
      reading={reading}
      rc5Theme={rc5Theme}
      logoPath={logo && logo.source === logoPath ? logo.url : undefined}
      courseTitle={title}
      activeIndex={index}
      progress={unit.progress.auProgress}
      slides={entries}
      onSelect={select}
      showExit={false}
    >
      {index === entries.length ? (
        <Summary slides={entries} select={select} />
      ) : (
        <LessonSlide session={session} />
      )}
      <ResultMessages activeTab={index} />
      <LessonResultDialog onExit={() => select(entries.length)} />
    </LessonFrame>
  );
}

function Screen({
  lessons,
  initial,
  mode,
  courseTheme,
  orgTheme,
  title,
  back,
  read,
  coursePath,
  onError,
}: {
  lessons: PreviewLesson[];
  initial: number;
  mode: 'light' | 'dark';
  courseTheme?: Rc5Theme;
  orgTheme?: Rc5Theme;
  title: string;
  back: (lesson: PreviewLesson, index: number) => void;
  read: Parameters<typeof previewAssets>[2];
  coursePath?: string;
  onError: NonNullable<ReaderSession['onError']>;
}) {
  const reading = useReadingSettings(mode);
  const compact = useMediaQuery(learnerLayout.phoneWindow);
  const [selected, choose] = useState(initial);
  const lesson = lessons[selected];
  const [index, setIndex] = useState(lesson.start);
  const last = useRef(lesson.start);
  const [visits] = useState(() => new Map<PreviewLesson, Visit>());
  const dispatch = useDispatch();
  const notify = useToaster();
  const visit = useMemo(() => {
    const value = visits.get(lesson) ?? visitLesson(lesson.au, dispatch);
    visits.set(lesson, value);
    return value;
  }, [lesson, visits, dispatch]);
  const select = (next: number) => {
    if (next < lesson.au.slides.length) last.current = next;
    setIndex(next);
  };
  const [media, setMedia] = useState<{
    lesson: PreviewLesson;
    assets: ReaderSession['assets'];
  }>();
  useLayoutEffect(() => {
    const files = previewAssets(coursePath, lesson.au.dirPath, read);
    setMedia({
      lesson,
      assets: {
        editorHtml: true,
        resolve: files.resolve,
        openFile: (address, save) => {
          files.openFile(address, save).then(
            (message) => {
              if (message) notify({ severity: 'info', message });
            },
            () =>
              notify({
                severity: 'error',
                message: 'The file of this link could not be opened.',
              }),
          );
        },
        mediaPlugins: [
          videoPlugin({
            disableVideoResize: true,
            disableVideoSettingsButton: true,
            videoPreviewHandler: files.resolve,
          }),
          audioPlugin({
            disableAudioSettingsButton: true,
            audioPreviewHandler: files.resolve,
          }),
        ],
      },
    });
    return files.release;
  }, [coursePath, lesson, read, notify]);
  const root = useRef<HTMLDivElement>(null);
  // Each table cell mounts a nested editor, then switches to reading mode.
  // Wait for both commits before laying out all the rows together.
  useLayoutEffect(() => {
    const overlay = root.current;
    if (!overlay || media?.lesson !== lesson) return;
    overlay.setAttribute('data-loading-tables', '');
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        overlay.removeAttribute('data-loading-tables'),
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      overlay.removeAttribute('data-loading-tables');
    };
  }, [media, lesson, index]);
  const leave = useCallback(() => back(lesson, last.current), [back, lesson]);
  useLayoutEffect(() => {
    const overlay = root.current;
    if (!overlay) return;
    const outside = Array.from(document.body.children).filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement && element !== overlay && !element.inert,
    );
    outside.forEach((element) => {
      element.inert = true;
      element.querySelectorAll('video,audio').forEach((media) => {
        if (media instanceof HTMLMediaElement && !media.paused) media.pause();
      });
    });
    overlay.querySelector('button')?.focus();
    return () => {
      outside.forEach((element) => {
        element.inert = false;
      });
    };
  }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat || event.isComposing) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target !== document.body &&
        target.closest('[role="dialog"],[role="menu"],[role="listbox"]') !==
          root.current
      )
        return;
      queueMicrotask(() => {
        const slideControl =
          target instanceof Element && target.closest('[data-slide-control]');
        if (root.current && (!event.defaultPrevented || slideControl)) leave();
      });
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [leave]);
  return createPortal(
    <CoursePresentationProvider
      themeMode={reading.mode}
      courseTheme={courseTheme}
      orgTheme={orgTheme}
    >
      <GlobalStyles styles={readerStyles(reading.mode)} />
      <Box
        ref={root}
        role="dialog"
        data-full-page=""
        aria-modal="true"
        aria-label="Lesson preview"
        sx={{
          position: 'fixed',
          inset: 0,
          zIndex: (theme) => theme.zIndex.drawer - 1,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          bgcolor: 'background.default',
          color: 'text.primary',
          fontFamily: 'var(--rc-ui)',
          '&[data-loading-tables] main table': { display: 'none' },
          '& [data-reader]': { lineHeight: 'normal' },
        }}
      >
        <Stack
          role="group"
          aria-label="Preview controls"
          direction="row"
          alignItems="center"
          spacing={1}
          sx={{
            px: compact ? 1 : 2,
            py: 0.5,
            bgcolor: 'var(--rc-panel)',
            borderBottom: 'var(--rc-learner-rule)',
          }}
        >
          <ToolbarButton
            Icon={ArrowLeft}
            iconOnly={compact}
            label="Back to editor"
            onClick={leave}
          />
          {lessons.length > 1 && (
            <Box
              component="select"
              aria-label="Preview lesson"
              value={selected}
              onChange={(event) => {
                const position = Number(event.currentTarget.value);
                choose(position);
                last.current = lessons[position].start;
                setIndex(last.current);
              }}
              sx={{
                minWidth: 0,
                maxWidth: '100%',
                flexShrink: 1,
                color: 'var(--rc-text)',
                bgcolor: 'var(--rc-panel)',
                border: 'var(--rc-learner-rule)',
                borderRadius: 1,
                px: 1,
                fontFamily: 'inherit',
                fontSize: controlSizes.text,
                minHeight: controlSizes.target,
              }}
            >
              {lessons.map(({ au }, position) => (
                <option key={position} value={position}>
                  {au.auName || au.title || `Lesson ${position + 1}`}
                </option>
              ))}
            </Box>
          )}
        </Stack>
        <Box
          sx={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}
        >
          {media?.lesson === lesson && (
            <Reader
              key={selected}
              title={title}
              reading={reading}
              visit={visit}
              assets={media.assets}
              onError={lesson.current ? onError : undefined}
              lesson={lesson}
              index={index}
              select={select}
            />
          )}
        </Box>
      </Box>
    </CoursePresentationProvider>,
    document.body,
  );
}

export default function LessonPreview({
  trigger,
  close,
}: {
  trigger: HTMLButtonElement;
  close: () => void;
}) {
  const mode = useTheme().palette.mode;
  const { getMarkdownData } = useContext(RC5Context);
  const notify = useToaster();
  const {
    courseData,
    currentAuIndex,
    currentBlockIndex,
    currentSlideIndex,
    changeLesson,
  } = useCourseData();
  const { handleBlobImageFile, downloadCmi5Player } = useContext(GitContext);
  const repo = useSelector(currentRepoAccessObjectSel);
  const coursePath = useSelector(selectedCoursePathSel);
  const read = useCallback(
    (path: string, type: string) =>
      repo ? handleBlobImageFile(repo, path, type) : Promise.resolve(null),
    [repo, handleBlobImageFile],
  );
  const [draft] = useState(getMarkdownData);
  const original =
    courseData.blocks[currentBlockIndex]?.aus[currentAuIndex]?.slides[
      currentSlideIndex
    ]?.content;
  const unreadable = useRef(false);
  const onError = useCallback(
    (index: number, reason: string) => {
      if (
        index === currentSlideIndex &&
        ['header', 'markdown', 'slide'].includes(reason)
      )
        unreadable.current = true;
    },
    [currentSlideIndex],
  );
  const [lessons] = useState(() =>
    previewLessons(
      courseData,
      {
        block: currentBlockIndex,
        lesson: currentAuIndex,
        slide: currentSlideIndex,
      },
      draft,
    ),
  );
  const [store] = useState(() =>
    configureStore({
      reducer: {
        commonApp: commonAppReducer,
        commonAppTrans: commonAppTransReducer,
        auCTF: ctfReducer,
        progressNotification: progressNotificationReducer,
      },
    }),
  );
  const [orgTheme, setOrgTheme] = useState<Rc5Theme>();
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (window.fsApi)
        return configuredTheme(await window.fsApi.readPlayerConfig());
      if (!downloadCmi5Player) return;
      const { default: JSZip } = await import('jszip');
      const archive = await JSZip.loadAsync(
        await (await downloadCmi5Player()).blob(),
      );
      return packagedTheme(archive);
    };
    load()
      .then((theme) => {
        if (active) setOrgTheme(theme);
      })
      .catch(() => {
        if (active)
          notify({
            severity: 'warning',
            message:
              'The colors of your organization could not be loaded. Preview shows the default colors.',
          });
      });
    return () => {
      active = false;
    };
  }, [downloadCmi5Player, notify]);
  const back = useCallback(
    (lesson: PreviewLesson, index: number) => {
      close();
      const invalidDraft =
        draft !== undefined &&
        draft !== original &&
        (unreadable.current || !validateYamlFrontmatter(draft).isValid);
      if (invalidDraft) {
        notify({
          severity: 'warning',
          message:
            'Your draft could not be read. Check the Markdown before leaving this slide.',
        });
      } else if (!lesson.current || index !== currentSlideIndex) {
        changeLesson(lesson.block, lesson.lesson, index);
      }
      focusPreviewButton(trigger);
    },
    [close, changeLesson, currentSlideIndex, trigger, draft, original, notify],
  );
  return (
    <Provider store={store}>
      <Screen
        lessons={lessons}
        initial={Math.max(
          0,
          lessons.findIndex((item) => item.current),
        )}
        mode={mode}
        title={courseData.courseTitle}
        courseTheme={courseData.courseTheme}
        orgTheme={orgTheme}
        read={read}
        coursePath={coursePath}
        back={back}
        onError={onError}
      />
    </Provider>
  );
}
