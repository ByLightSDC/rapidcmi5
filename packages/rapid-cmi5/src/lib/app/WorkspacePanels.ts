import { editorBar } from '@rapid-cmi5/ui';
import { createContext, useContext, useState } from 'react';

type SideView = 'contents' | 'properties' | 'closed';

export function useWorkspaceLayout(
  width: number | undefined,
  editing: boolean,
) {
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(
    null,
  );
  const [choice, setChoice] = useState<SideView>();
  const [narrow, setNarrow] = useState(false);
  // Opening or dismissing a drawer is independent of the docked layout.
  const [drawer, setDrawer] = useState(false);
  if (!narrow && drawer) setDrawer(false);
  const [focused, setFocused] = useState(false);
  if (!editing && focused) setFocused(false);

  // Until the author chooses a view, show headings only beside a wide slide.
  const initial =
    width !== undefined && width >= editorBar.contentsDefault
      ? 'contents'
      : 'closed';
  const side = (name: Exclude<SideView, 'closed'>) => ({
    open: !focused && !drawer && (choice ?? initial) === name,
    toggle: () => {
      setDrawer(false);
      setChoice((current) => ((current ?? initial) === name ? 'closed' : name));
    },
  });

  return {
    toolbar,
    setToolbar,
    headerActions,
    setHeaderActions,
    contents: {
      ...(narrow
        ? {
            open: !focused && drawer,
            toggle: () => setDrawer((current) => !current),
          }
        : side('contents')),
      narrow,
      setNarrow,
    },
    properties: side('properties'),
    focus: { open: focused, toggle: () => setFocused((value) => !value) },
  };
}

export const WorkspacePanelsContext = createContext<
  | (ReturnType<typeof useWorkspaceLayout> & {
      /** Whether the side panel lies over the editing area. */
      isCovered?: boolean;
    })
  | null
>(null);

/** A standalone editor can render its controls locally without the workspace. */
export function useWorkspacePanels() {
  return useContext(WorkspacePanelsContext);
}
