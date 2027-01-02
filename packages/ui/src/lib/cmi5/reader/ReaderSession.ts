import type { ReactElement } from 'react';
import { createContext, useContext } from 'react';
import type { SxProps } from '@mui/material';
import type {
  AuContextProps,
  CourseAUProgress,
  CourseAU,
  OuterStyle,
  ScenarioContent,
  SlideIdentifier,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import type { MDXEditorProps } from '@mdxeditor/editor';
import type { ThemeMode } from '../../redux/commonAppReducer';

type LabProps = {
  kind: SlideActivityType.SCENARIO | SlideActivityType.CONSOLES;
  auProps: Partial<AuContextProps>;
  content: ScenarioContent;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
};
export interface ReaderSession
  extends Pick<
    AuContextProps,
    | 'activeTab'
    | 'slideData'
    | 'setActiveTab'
    | 'isAuthenticated'
    | 'isTestMode'
    | 'setActivityCache'
    | 'getActivityCache'
    | 'submitScore'
    | 'setProgress'
  > {
  lesson: CourseAU;
  unit?: CourseAUProgress;
  passMissing?: boolean;
  record: 'known' | 'pending' | 'failed';
  omitUnavailable: (slide: SlideIdentifier, part?: string) => void;
  onError?: (index: number, reason: string) => void;
  engage: (index: number, event: 'scroll_complete' | 'dwell_complete') => void;
  dismissResult?: (guid: string, id: string) => void;
  mediaReady?: (root: HTMLElement, index: number) => void;
  assets: {
    editorHtml?: boolean;
    mediaPlugins: NonNullable<MDXEditorProps['plugins']>;
    resolve?: (source: string) => Promise<string>;
    /** Opens a file that a link names. The browser follows the link without it. */
    openFile?: (address: string, save: boolean) => void;
  };
  preferences: { mode: ThemeMode; slideWidth?: number };
  lab: (props: LabProps) => ReactElement;
}
export const ReaderContext = createContext<ReaderSession | null>(null);
export function useReaderSession() {
  const session = useContext(ReaderContext);
  if (!session) throw new Error('A lesson needs a reader session.');
  return session;
}
export const ReaderRoot = createContext<React.RefObject<HTMLElement> | null>(
  null,
);
