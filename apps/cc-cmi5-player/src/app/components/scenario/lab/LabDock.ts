import type { ScenarioContent } from '@rapid-cmi5/cmi5-build-common';
import type { LabTasks } from './labTypes';
import { createContext, type Dispatch, type SetStateAction } from 'react';

/** The other windows take the ID of the floating console they hold. */
export const mainWindow = 'main';

/** The place for a lab window beside the slide. The frame of the player provides it. */
export type LabDock = {
  /** The element for the docked window, or null while there is none. */
  slot: HTMLElement | null;
  setWanted: (wanted: boolean) => void;
  hidden: string[];
  setHidden: Dispatch<SetStateAction<string[]>>;
  /** Keeps the pointer and the keyboard out of a lesson that a lab window covers. */
  setCovered: (covered: boolean) => void;
};

export const LabDockContext = createContext<LabDock>({
  slot: null,
  setWanted: () => undefined,
  hidden: [],
  setHidden: () => undefined,
  setCovered: () => undefined,
});

/** The task list belongs to the scenario of the visible machine. */
export const LabTasksContext = createContext<
  (scenario?: string | ScenarioContent) => LabTasks | undefined
>(() => undefined);
