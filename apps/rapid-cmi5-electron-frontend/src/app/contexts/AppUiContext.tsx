import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import type { AiPanelMode, SuggestedEdit } from '@rapid-cmi5/react-editor';
import { detectIsElectron } from '../utils/appType';

interface AppUiContextType {
  isElectron: boolean;
  aiOpen: boolean;
  terminalOpen: boolean;
  aiThinking: boolean;
  /** Waits here while the panel is hidden. */
  suggestedEdit: SuggestedEdit | null;
  /** The same edit, while the author has not decided about it. */
  waitingEdit: SuggestedEdit | null;
  openAiPanel: (mode?: AiPanelMode) => void;
  closeAiPanel: () => void;
  toggleAiPanel: () => void;
  toggleTerminalPanel: () => void;
  setTerminalOpen: (open: boolean) => void;
  setAiThinking: (thinking: boolean) => void;
  setSuggestedEdit: (edit: SuggestedEdit | null) => void;
}

const noop = () => {
  return;
};

export const AppUiContext = createContext<AppUiContextType>({
  isElectron: false,
  aiOpen: false,
  terminalOpen: false,
  aiThinking: false,
  suggestedEdit: null,
  waitingEdit: null,
  openAiPanel: noop,
  closeAiPanel: noop,
  toggleAiPanel: noop,
  toggleTerminalPanel: noop,
  setTerminalOpen: noop,
  setAiThinking: noop,
  setSuggestedEdit: noop,
});

export function useAppUi() {
  return useContext(AppUiContext);
}

interface AppUiProviderProps {
  children: ReactNode;
}

export function AppUiProvider({ children }: AppUiProviderProps) {
  const isElectron = detectIsElectron();
  const [aiOpen, setAiOpen] = useState(false);
  const [terminalOpenState, setTerminalOpenState] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [suggestedEdit, setSuggestedEdit] = useState<SuggestedEdit | null>(
    null,
  );
  const isWaiting =
    suggestedEdit?.state === 'waiting' || suggestedEdit?.state === 'elsewhere';
  const waitingEdit = isWaiting ? suggestedEdit : null;

  const openAiPanel = useCallback((_mode?: AiPanelMode) => {
    setTerminalOpenState(false);
    setAiOpen(true);
  }, []);

  const closeAiPanel = useCallback(() => {
    setAiOpen(false);
  }, []);

  const toggleAiPanel = useCallback(() => {
    setAiOpen((open) => {
      if (open) {
        return false;
      }

      setTerminalOpenState(false);
      return true;
    });
  }, []);

  const setTerminalOpen = useCallback((open: boolean) => {
    if (open) {
      setAiOpen(false);
    }
    setTerminalOpenState(open);
  }, []);

  const toggleTerminalPanel = useCallback(() => {
    setTerminalOpenState((open) => {
      if (open) {
        return false;
      }

      setAiOpen(false);
      return true;
    });
  }, []);

  const value = useMemo(
    () => ({
      isElectron,
      aiOpen,
      terminalOpen: terminalOpenState,
      aiThinking,
      suggestedEdit,
      waitingEdit,
      openAiPanel,
      closeAiPanel,
      toggleAiPanel,
      toggleTerminalPanel,
      setTerminalOpen,
      setAiThinking,
      setSuggestedEdit,
    }),
    [
      isElectron,
      aiOpen,
      terminalOpenState,
      aiThinking,
      suggestedEdit,
      waitingEdit,
      openAiPanel,
      closeAiPanel,
      toggleAiPanel,
      toggleTerminalPanel,
      setTerminalOpen,
    ],
  );

  return (
    <AppUiContext.Provider value={value}>{children}</AppUiContext.Provider>
  );
}
