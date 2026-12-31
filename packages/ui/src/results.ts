// The state and the texts of the results. A store loads them without the screens of the reader.
export {
  buildActivityToast,
  buildUnitResult,
  getActivityTitle,
} from './lib/cmi5/reader/results/notifications';
export {
  default as progressNotificationReducer,
  dismissResult,
  queueProgressToast,
  setUnitResult,
} from './lib/cmi5/reader/results/resultReducer';
