import { Cell, type RealmPlugin } from '@mdxeditor/editor';
import {
  ActivityScore,
  GetActivityCacheHandler,
  Rc5Theme,
  SetActivityCacheHandler,
  SetCmi5ProgressHandler,
  SubmitCmiScoreHandler,
} from '@rapid-cmi5/cmi5-build-common';

/**
 * Whether editor will display what CMI5 participants see
 */
export const editorInPlayback$ = Cell<boolean>(true);

/** A separate read-only view owns the slide and its table of contents while active. */
export const commentPreview$ = Cell<RealmPlugin[] | null>(null);

export const setProgress$ = Cell<SetCmi5ProgressHandler | null>(null);
export const submitScore$ = Cell<SubmitCmiScoreHandler | null>(null);
export const getActivityCache$ = Cell<GetActivityCacheHandler | null>(null);
export const setActivityCache$ = Cell<SetActivityCacheHandler | null>(null);

/**
 * Current lesson theme — published by RC5VisualEditor and RC5Player so that
 * Lexical DecoratorNode editors (e.g. TableEditor) can read lesson theme
 * settings even though they render via Lexical portals outside the React
 * context provider tree.
 */
export const courseTheme$ = Cell<Rc5Theme | undefined>(undefined);
