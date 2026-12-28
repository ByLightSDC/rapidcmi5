import { createContext, useContext } from 'react';
import { useTheme } from '@mui/material/styles';
import type { HostOptions } from './hostOptions';

const HostOptionsContext = createContext<Partial<HostOptions>>({});

export const HostOptionsProvider = HostOptionsContext.Provider;

/** What the host passed to the editor. A host may leave out any of it. */
export const useHostOptions = () => useContext(HostOptionsContext);

const nothing = () => undefined;
const noPanel = {
  available: false,
  enabled: false,
  open: false,
  thinking: false,
  toggle: nothing,
  hide: nothing,
};

/**
 * What the header and the frame need from the host. A host that says nothing
 * gets the compact bar, because the page around the editor is its own then.
 */
export function useShellHost(): HostOptions {
  const resolvedMode = useTheme().palette.mode;
  const {
    chrome = { headerVisible: false, breadcrumbsVisible: false },
    appearance = {
      preference: 'system',
      resolvedMode,
      setPreference: nothing,
    },
    settings = { open: nothing },
    terminal = noPanel,
    ai = noPanel,
    onProjectChange = nothing,
    ...rest
  } = useHostOptions();
  return {
    chrome,
    appearance,
    settings,
    terminal,
    ai,
    onProjectChange,
    ...rest,
  };
}
