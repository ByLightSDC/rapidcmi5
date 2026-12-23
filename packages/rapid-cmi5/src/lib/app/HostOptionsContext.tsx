import { createContext, useContext } from 'react';
import type { HostOptions } from './hostOptions';

const HostOptionsContext = createContext<Partial<HostOptions>>({});

export const HostOptionsProvider = HostOptionsContext.Provider;

/** What the host passed to the editor. A host may leave out any of it. */
export const useHostOptions = () => useContext(HostOptionsContext);
