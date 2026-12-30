import { controlSizes, editorBar } from '@rapid-cmi5/ui';
import { createContext } from 'react';
import useMediaQuery from '@mui/material/useMediaQuery';

/** The brand draws interface icons at 20 pixels, and 16 beside a text. */
export const iconSize = controlSizes.icon;
export const smallIconSize = controlSizes.smallIcon;

/** The brand sizes of the artwork in a header. */
export const markSize = editorBar.headerMark;
export const wordmarkHeight = editorBar.wordmark;

/** Below this window width the rail hides and its tools stay in the project menu. */
const railMinWindowWidth = 920;

/** Below this width of its own the header shows icons where it can. */
const wideHeaderMinWidth = editorBar.headerCompact;

/** The side panel gives way before the editing area gets narrower than this. */
export const editingAreaMinWidth = 600;
export const sidePanelMinWidth = 220;

/** The share of the width that the side panel takes at first, in percent. */
export const sidePanelDefaultShare = 26;

/** The header measures itself, because a panel beside it can take its space. */
export const headerContainer = {
  containerName: 'shell-header',
  containerType: 'inline-size',
} as const;
export const narrowHeader = `@container shell-header (max-width: ${wideHeaderMinWidth - 0.05}px)`;

/** Below this width a text beside an icon gives way too, and stays in the name. */
const phoneHeaderMinWidth = 400;
export const phoneHeader = `@container shell-header (max-width: ${phoneHeaderMinWidth - 0.05}px)`;

export function useRailHidden() {
  return useMediaQuery(`(max-width: ${railMinWindowWidth - 0.05}px)`, {
    noSsr: true,
  });
}

/** Menus and popovers take this as their duration, so nothing moves when the device asks for that. */
export function useTransitionDuration(): 'auto' | 0 {
  return useMediaQuery('(prefers-reduced-motion: reduce)', { noSsr: true })
    ? 0
    : 'auto';
}

/** Hides a text from sight and keeps it in the accessible name. */
export const srOnly = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
} as const;

export const ellipsis = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;

/**
 * The side panel calls this once something it offered has opened in the editing
 * area, so that a panel lying on top of that area gets out of the way.
 */
export const ShowEditorContext = createContext<() => void>(() => undefined);

/** The controls that a message can point at, or that focus can return to. */
export type ControlId =
  | 'recent-projects'
  | 'project-menu'
  | 'settings'
  | 'save'
  | 'project-settings'
  | 'close-project'
  | 'delete-project'
  | 'outline'
  | 'files'
  | 'changes'
  | 'source-control'
  | 'terminal'
  | 'ai';

export type RegisterControl = (
  id: ControlId,
  element: HTMLElement | null,
) => void;

/** The outline can place its actions beside the panel heading. */
export const OutlineActionsContext = createContext<HTMLDivElement | null>(null);
