import { createContext } from 'react';

/**
 * Context shared by tab components to manage selection and focus.
 */
export interface iTabsContext {
  /**
   * The index of the currently active tab.
   * This is typically used to determine which tab panel to display.
   */
  tab: number;
}

/**
 * React Context for managing tab state in a tabbed interface.
 *
 * Provides shared access to:
 * - `tab`: The currently active tab index.
 */
export const TabsContext = createContext<iTabsContext>({} as iTabsContext);
