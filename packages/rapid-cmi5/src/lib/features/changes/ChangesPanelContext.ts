import { createContext } from 'react';
import type { Place } from './ChangeDetail';
import type { Reviewed } from '../../services/git/commitRules';

/** A typed commit message, and the changes that it describes once they are known. */
export interface CommitDraft {
  text: string;
  reviewed?: Reviewed;
  /** The files that were listed when the text was typed. */
  paths?: Set<string>;
}

/** A panel can put its selection in the editor and bring the list back on small screens. */
export const ChangesPanelContext = createContext<{
  editor: HTMLDivElement | null;
  header: HTMLDivElement | null;
  showEditor: () => void;
  inlineChanges?: boolean;
  commitDraft: { projectId: string; current?: CommitDraft };
  /** What the author looked at last in this project, for the way back from the editor. */
  lastShown: { projectId: string; current?: Place & { id: string } };
  saveInline: (inline: boolean) => boolean;
  narrow: boolean;
  /** Whether the list fills a window that has no room for the editor beside it. */
  covers: boolean;
  showList: () => void;
  setReviewPosition: (position: string) => void;
} | null>(null);
