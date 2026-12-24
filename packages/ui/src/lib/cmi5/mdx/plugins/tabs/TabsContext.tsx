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
  /**
   * The start of the ids that link each tab of this block to its panel.
   */
  idPrefix: string;
}

/**
 * React Context for managing tab state in a tabbed interface.
 *
 * Provides shared access to:
 * - `tab`: The currently active tab index.
 * - `idPrefix`: The start of the ids of the tabs and their panels.
 */
export const TabsContext = createContext<iTabsContext>({} as iTabsContext);
