import { useContext, useMemo, useState } from 'react';
import { GitContext } from '../../../state/session/GitContext';
import { ChangesPanelContext } from '../ChangesPanelContext';
import { ChangesScreen } from '../ChangesScreen';

/** Supply the same destinations for the toolbar and editor as the workspace. */
export function ChangesInPanel({ isOpen = true }: { isOpen?: boolean }) {
  const [header, setHeader] = useState<HTMLDivElement | null>(null);
  const [editor, setEditor] = useState<HTMLDivElement | null>(null);
  const { currentRepo } = useContext(GitContext);
  const commitDraft = useMemo(
    () => ({ projectId: currentRepo ?? '' }),
    [currentRepo],
  );
  const lastShown = useMemo(
    () => ({ projectId: currentRepo ?? '' }),
    [currentRepo],
  );
  return (
    <ChangesPanelContext.Provider
      value={{
        header,
        editor,
        commitDraft,
        lastShown,
        narrow: false,
        covers: false,
        saveInline: () => false,
        showEditor: () => undefined,
        showList: () => undefined,
        setReviewPosition: () => undefined,
      }}
    >
      <div ref={setHeader} role="toolbar" />
      <div ref={setEditor} role="main" />
      {isOpen && <ChangesScreen />}
    </ChangesPanelContext.Provider>
  );
}
