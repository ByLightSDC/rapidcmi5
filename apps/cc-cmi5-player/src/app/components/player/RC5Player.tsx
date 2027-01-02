import { useContext, useSyncExternalStore } from 'react';
import { useSelector } from 'react-redux';
import {
  getActivityStatusKey,
  SlideActivityType,
  withoutUnshownDefaults,
} from '@rapid-cmi5/cmi5-build-common';
import { LessonSlide, type ReaderSession, themeColor } from '@rapid-cmi5/ui';
import { audioPlugin, videoPlugin } from '@rapid-cmi5/react-editor';
import { logger } from '../../debug';
import {
  auJsonSel,
  courseAUProgressSel,
  setCourseAUProgress,
  slideWidth,
} from '../../redux/auReducer';
import { dismissResult } from '@rapid-cmi5/ui/results';
import { setActiveTab } from '../../redux/navigationReducer';
import { store } from '../../redux/store';
import { AuManagerContext } from '../../session/AuManager';
import {
  storedProgressState,
  subscribeToStoredProgress,
} from '../../utils/CourseAUProgressHelpers';
import { isPassMissing } from '../../utils/AcceptedResult';
import { mediaEventManager } from '../../utils/MediaEventManager';
import ScenarioConsoles from '../scenario/ScenarioConsoles';
import TeamScenarioExercise from '../team-consoles/TeamScenarioExercise';
import { useRecordEngagement } from './useSlideEngagement';

const player: Pick<
  ReaderSession,
  | 'assets'
  | 'lab'
  | 'dismissResult'
  | 'omitUnavailable'
  | 'onError'
  | 'mediaReady'
> = {
  assets: {
    mediaPlugins: [
      videoPlugin({
        disableVideoResize: true,
        disableVideoSettingsButton: true,
      }),
      audioPlugin({ disableAudioSettingsButton: true }),
    ],
  },
  lab: ({ kind, content, ...props }) =>
    kind === SlideActivityType.SCENARIO ? (
      <ScenarioConsoles
        {...props}
        content={{
          name: content.name ?? '',
          uuid: content.uuid,
          promptClassId: content.promptClass,
        }}
      />
    ) : (
      <TeamScenarioExercise {...props} content={content} />
    ),
  dismissResult: (guid, id) =>
    store.dispatch(dismissResult(getActivityStatusKey(guid, id))),
  omitUnavailable: (slide, part) => {
    const current = courseAUProgressSel(store.getState());
    if (!current || current.courseStructure.slides[slide.slideIndex] !== slide)
      return;
    const next = withoutUnshownDefaults(current, slide.slideGuid, part);
    if (next !== current) store.dispatch(setCourseAUProgress(next));
  },
  onError: (index, reason) =>
    logger.error(
      'Could not display slide content',
      { slide: index + 1, reason },
      'auManager',
    ),
  mediaReady: (root, index) => {
    logger.debug(
      `Attaching media event listeners for slide ${index}`,
      undefined,
      'media',
    );
    mediaEventManager.attachMediaEventListeners(root);
  },
};

export default function RC5Player() {
  const au = useContext(AuManagerContext);
  const stored = useSyncExternalStore(
    subscribeToStoredProgress,
    storedProgressState,
  );
  const session: ReaderSession = {
    ...au,
    ...player,
    setActiveTab: (index) => store.dispatch(setActiveTab(index)),
    lesson: useSelector(auJsonSel),
    unit: useSelector(courseAUProgressSel),
    passMissing: isPassMissing(),
    preferences: {
      mode: useSelector(themeColor),
      slideWidth: useSelector(slideWidth),
    },
    record: au.isTestMode ? 'known' : stored,
    engage: useRecordEngagement(),
  };
  return <LessonSlide session={session} />;
}
