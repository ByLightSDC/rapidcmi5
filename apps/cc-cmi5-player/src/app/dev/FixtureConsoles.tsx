import { useContext, type ReactNode } from 'react';
import { ConsoleContext } from '../components/scenario/console/ConsoleContext';

export default function FixtureConsoles({ children }: { children: ReactNode }) {
  const context = useContext(ConsoleContext);
  return (
    <ConsoleContext.Provider
      value={{
        ...context,
        isConsoleReady: (status) => status === 'Ready',
        addConsoleWindow: async () => undefined,
      }}
    >
      {children}
    </ConsoleContext.Provider>
  );
}
