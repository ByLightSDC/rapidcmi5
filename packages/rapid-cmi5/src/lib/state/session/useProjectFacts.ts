import { useEffect, useRef, useState } from 'react';
import type { GitOperations } from '../../services/git/gitOperations';
import {
  type GitFacts,
  type ProjectFacts,
  type PushReceipt,
  known,
  unknown,
  unreadGitFacts,
} from '../../services/git/projectFacts';
import { hasUnsavedText } from '../../services/storage/unsavedText';
import {
  fsType,
  getRepoPath,
  type RepoAccessObject,
} from '../../services/storage/repository';

const notChecked = unknown(
  'This project has not been checked yet.',
  'notChecked',
);
const noSave = unknown('No save has been confirmed since opening the project.');
const noContact = unknown(
  'The last contact with this remote branch is unknown.',
  'notChecked',
);

export function emptyProjectFacts(): ProjectFacts {
  return {
    saved: noSave,
    unsaved: notChecked,
    pushed: noContact,
    ...unreadGitFacts('The project has not been checked yet.', 'notChecked'),
  };
}

interface Contact {
  branch: string;
  trackingRef: string;
  oid: string;
  at: number;
  trackingSaved: boolean;
  isPush: boolean;
  address?: string;
}

export function useProjectFacts(
  repo: RepoAccessObject | null,
  operator: GitOperations,
  desktop: boolean,
) {
  const [facts, setFacts] = useState<GitFacts>(emptyProjectFacts);
  const [isTipOnRemote, setIsTipOnRemote] = useState(false);
  const snapshot = useRef(emptyProjectFacts());
  const contact = useRef<Contact | null>(null);
  const request = useRef(0);
  const project = useRef<string | null>(null);
  const open = useRef(repo);
  open.current = repo;

  const resetFacts = () => {
    request.current++;
    contact.current = null;
    project.current = null;
    snapshot.current = emptyProjectFacts();
    setFacts(snapshot.current);
  };

  useEffect(
    () => () => {
      request.current++;
      project.current = null;
    },
    [],
  );

  const readProjectFacts = (): ProjectFacts => {
    if (!repo || getRepoPath(repo) !== project.current)
      return emptyProjectFacts();
    let unsaved: ProjectFacts['unsaved'];
    try {
      unsaved = known(hasUnsavedText());
    } catch {
      unsaved = unknown('The editor could not check for unsaved changes.');
    }
    return { ...snapshot.current, unsaved };
  };

  const recordSave = async (
    r: RepoAccessObject,
    save: () => Promise<string[]>,
  ) => {
    const current = snapshot.current;
    try {
      const changed = await save();
      current.saved = known({
        project: r.repoName,
        storage:
          !desktop && r.fileSystemType === fsType.inBrowser
            ? 'browser'
            : 'computer',
      });
      return changed;
    } catch (error) {
      current.saved = unknown('The last save could not be confirmed.');
      throw error;
    }
  };

  const resolvePushStatus = async (
    r: RepoAccessObject,
    update?: { at: number; receipt?: PushReceipt; fetched?: string },
  ) => {
    const path = getRepoPath(r);
    const id = ++request.current;
    let result: GitFacts;
    try {
      result = await operator.gitFacts(r);
    } catch {
      result = unreadGitFacts('The Git data could not be read.');
    }
    if (
      id !== request.current ||
      (open.current && path !== getRepoPath(open.current))
    )
      return;
    if (path !== project.current) {
      project.current = path;
      snapshot.current = emptyProjectFacts();
      contact.current = null;
    }
    const { branch, tracking, trackingRef, committed, remote } = result;
    const receipt = update?.receipt;
    const oid = receipt?.oid ?? update?.fetched ?? tracking;
    if (
      update &&
      branch &&
      oid &&
      trackingRef &&
      (receipt || !result.separatePushRemote)
    ) {
      contact.current = {
        at: update.at,
        branch,
        trackingRef,
        oid,
        trackingSaved: receipt?.trackingSaved ?? true,
        isPush: !!receipt,
        address: receipt?.address,
      };
    }
    // A push proves nothing about another address, or about one that is not clear.
    const last =
      contact.current?.branch === branch &&
      contact.current?.trackingRef === trackingRef &&
      (contact.current?.isPush
        ? !!result.pushAddress && contact.current.address === result.pushAddress
        : !result.separatePushRemote)
        ? contact.current
        : null;
    let pushed: ProjectFacts['pushed'] = noContact;
    if (last && !last.trackingSaved && tracking !== last.oid) {
      result.unpushed = unknown(
        'The push succeeded but the local remote branch was not updated.',
      );
      if (committed.kind === 'known' && committed.value === last.oid)
        pushed = known(true, last.at);
    } else if (
      last?.isPush &&
      result.separatePushRemote &&
      result.unpushed.kind === 'unknown' &&
      result.unpushed.code === 'noPushConfirmed' &&
      committed.kind === 'known' &&
      committed.value === last.oid
    ) {
      // The accepted push is the proof that the tracking ref cannot give.
      result.unpushed = known(0, last.at);
      pushed = known(true, last.at);
    }
    const { unpushed } = result;
    if (
      receipt &&
      update &&
      (committed.kind === 'unknown' || committed.value === receipt.oid)
    )
      pushed = known(true, update.at);
    else if (
      last &&
      last.oid === tracking &&
      unpushed.kind === 'known' &&
      committed.kind === 'known' &&
      committed.value
    ) {
      pushed = known(unpushed.value === 0, last.at);
    }
    Object.assign(snapshot.current, { committed, remote, unpushed, pushed });
    setFacts(result);
    setIsTipOnRemote(
      committed.kind === 'known' && committed.value === last?.oid,
    );
    return unpushed.kind === 'known';
  };

  const { committed, remote, unpushed } = facts;
  const noPushConfirmed =
    unpushed.kind === 'unknown' && unpushed.code === 'noPushConfirmed';
  return {
    readProjectFacts,
    recordSave,
    resetFacts,
    resolvePushStatus,
    isRepoConnectedToRemote: remote.kind === 'known' ? remote.value : null,
    noPushConfirmed,
    // A count that is not known does not mean that nothing waits.
    canPush:
      unpushed.kind === 'known'
        ? unpushed.value > 0
        : committed.kind === 'known' && !!committed.value && !isTipOnRemote,
    pushBranch: facts.trackingRef?.replace(/^refs\/remotes\//, ''),
    unpushedCommits: unpushed.kind === 'known' ? unpushed.value : null,
    checkError:
      remote.kind === 'unknown'
        ? remote.reason
        : unpushed.kind === 'unknown' && !noPushConfirmed
          ? unpushed.reason
          : null,
  };
}
