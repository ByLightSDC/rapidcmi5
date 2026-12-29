import { useContext, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider, useSelector } from 'react-redux';
import type { DirectiveDescriptor } from '@mdxeditor/editor';
import type { Directives } from 'mdast-util-directive';
import {
  getValidDirectiveMap,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  CoursePresentationProvider,
  QuotesContentDirectiveDescriptor,
  StatementDirectiveDescriptor,
  StepsDirectiveDescriptor,
} from '@rapid-cmi5/ui';
import {
  handleActivityScoring,
  handleSlideEngaged,
} from '../utils/LmsStatementManager';
import MenuLayout from '../components/Menu/MenuLayout';
import RC5Player from '../components/player/RC5Player';
import { useAuContent } from '../hooks/useAuContent';
import { auJsonSel, setCourseAUProgress } from '../redux/auReducer';
import { activeTabSel, setActiveTab } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { AuManagerContext } from '../session/AuManager';
import type { CourseAUProgress } from '../types/CourseAUProgress';
import {
  calculateProgressPercentage,
  getSlideChangedStatus,
  getCourseAUProgressFromLRS,
  markStoredProgressApplied,
  mergeRestoredProgress,
} from '../utils/CourseAUProgressHelpers';

/**
 * Makes a block with the attribute broken fail while it is drawn. No text in a
 * slide does that to these blocks.
 */
function failWhenBroken<T extends Directives>(
  descriptor: DirectiveDescriptor<T>,
) {
  const { Editor } = descriptor;
  descriptor.Editor = (props) => {
    if ('broken' in (props.mdastNode.attributes ?? {}))
      throw new Error('The block failed');
    return <Editor {...props} />;
  };
}
failWhenBroken(QuotesContentDirectiveDescriptor);
failWhenBroken(StatementDirectiveDescriptor);
failWhenBroken(StepsDirectiveDescriptor);

export function progress() {
  const unit = store.getState().au.courseAUProgress;
  if (!unit) throw new Error('Lesson has not loaded');
  return unit;
}

// Check what even a full view can earn without altering the displayed lesson.
export function engage(index: number) {
  const unit = progress();
  const { slideGuid } = unit.courseStructure.slides[index];
  const copy = { ...unit, progress: structuredClone(unit.progress) };
  Object.assign(copy.progress.slideStatus[slideGuid], {
    viewed: true,
    scrolledToBottom: true,
    dwellCompleted: true,
  });
  getSlideChangedStatus(copy, slideGuid);
  return calculateProgressPercentage(copy);
}

export async function readRecord(answer: CourseAUProgress | 404 | 503) {
  Object.defineProperty(cmi5Instance, 'xapi', {
    configurable: true,
    value: {
      async getState() {
        if (typeof answer === 'number')
          throw Object.assign(new Error('Record unavailable'), {
            status: answer,
          });
        return { data: answer };
      },
    },
  });
  const saved = await getCourseAUProgressFromLRS('https://example.com/lakes');
  if (saved) {
    store.dispatch(
      setCourseAUProgress(mergeRestoredProgress(progress(), saved)),
    );
    markStoredProgressApplied();
  }
}

// Record the same statements and state documents a learning system receives.
export async function studyFirstSlide(answer?: string) {
  const verbs: string[] = [];
  const records: CourseAUProgress['progress'][] = [];
  const launch = cmi5Instance.getLaunchParameters();
  const original = {
    getLaunchParameters: cmi5Instance.getLaunchParameters,
    getLaunchData: cmi5Instance.getLaunchData,
    progress: cmi5Instance.progress,
    sendXapiStatement: cmi5Instance.sendXapiStatement,
  };
  const client = cmi5Instance.xapi;
  Object.assign(cmi5Instance, {
    getLaunchParameters: () => ({
      ...launch,
      fetch: 'https://example.com/launch',
    }),
    getLaunchData: () => ({
      contextTemplate: { extensions: {}, contextActivities: {} },
    }),
    progress: async () => undefined,
    sendXapiStatement: async () => undefined,
  });
  Object.defineProperty(cmi5Instance, 'xapi', {
    configurable: true,
    value: {
      ...client,
      async createState({ state }: { state: Partial<CourseAUProgress> }) {
        if (state.progress) records.push(structuredClone(state.progress));
      },
      async sendStatement({
        statement,
      }: {
        statement: { verb: { id: string } };
      }) {
        verbs.push(statement.verb.id.split('/').pop() ?? '');
      },
    },
  });
  try {
    const { slideGuid, slideTitle } = progress().courseStructure.slides[0];
    await handleSlideEngaged(
      {
        slideGuid,
        slideNumber: 0,
        slideName: slideTitle,
        eventType: 'dwell_complete',
      },
      store.dispatch,
      store.getState,
    );
    if (answer !== undefined) {
      const content = auJsonSel(store.getState()).slides[0].content;
      const [activityContent] = getValidDirectiveMap(content ?? '').quiz;
      await handleActivityScoring(
        {
          slideGuid,
          slideIndex: 0,
          activityData: {
            activityType: RC5ActivityTypeEnum.quiz,
            activityContent,
            scoreData: { allAnswers: [answer] },
          },
        },
        store.dispatch,
        store.getState,
      );
    }
    return { verbs, records };
  } finally {
    Object.assign(cmi5Instance, original);
    Object.defineProperty(cmi5Instance, 'xapi', {
      configurable: true,
      value: client,
    });
  }
}

let tokenReads = 0;

/** Changes the token that the lesson was opened with. */
export function setToken(token: string) {
  const getAuthToken = () => {
    tokenReads += 1;
    return token;
  };
  Object.assign(cmi5Instance, { getAuthToken });
}

/** How often the player read that token. */
export const countTokenReads = () => tokenReads;

export { MenuLayout };

export function mount(
  container: HTMLElement,
  saved?: CourseAUProgress | 'pending' | 'test',
  Page: () => JSX.Element | null = RC5Player,
) {
  store.dispatch(setActiveTab(0));
  function Lesson() {
    const { loadContent, isContentLoaded, contentErrorMessage } =
      useAuContent();
    const activeTab = useSelector(activeTabSel);
    const slides = useSelector(auJsonSel)?.slides;
    const defaults = useContext(AuManagerContext);
    // Match AuManager, which changes the index before supplying the new text.
    const [slideData, setSlideData] = useState(defaults.slideData);
    useEffect(() => {
      setSlideData(slides?.[activeTab]?.content);
    }, [activeTab, slides]);
    const load = useRef(loadContent);
    useEffect(() => {
      let mounted = true;
      load
        .current()
        .then(async () => {
          if (mounted && saved !== 'pending' && saved !== 'test')
            await readRecord(saved ?? 404);
        })
        .catch((error) => {
          if (mounted) container.textContent = String(error);
        });
      return () => {
        mounted = false;
      };
    }, []);
    if (!isContentLoaded) return contentErrorMessage;
    return (
      <AuManagerContext.Provider
        value={{
          ...defaults,
          activeTab,
          slideData,
          isTestMode: saved === 'test',
        }}
      >
        <Page />
      </AuManagerContext.Provider>
    );
  }
  const root = createRoot(container);
  root.render(
    <Provider store={store}>
      <CoursePresentationProvider themeMode="light">
        <Lesson />
      </CoursePresentationProvider>
    </Provider>,
  );
  return () => root.unmount();
}
