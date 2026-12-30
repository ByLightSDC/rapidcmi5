import type { ComponentType } from 'react';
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

// Cells need the selection handler without the automatic link plugin.
// Its text transform creates drafts even when the table has only been opened.
export const tableCellSelection$ = Cell<ComponentType | null>(null);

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
