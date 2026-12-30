import type { ContextType } from 'react';
import { appLoadProblem } from '@rapid-cmi5/ui';
import type { DirMeta } from '@rapid-cmi5/cmi5-build-common';
import { errorMessage, hasErrorName } from '../../services/git/gitErrors';
import { StorageStoppedError } from '../../services/storage/browserStore';
import {
  FolderPermissionError,
  FolderUnavailableError,
} from '../../services/storage/folderStore';
import { projectRefusalMessage } from '../../services/storage/projectRefusal';
import { StorageHeldError } from '../../services/storage/writerLock';
import type { GitContext } from '../../state/session/GitContext';
import type {
  Destination,
  HostError,
  HostRequest,
  Outcome,
  ProjectHost,
  ProjectInfo,
  Prompt,
  RecentEntry,
} from './projectHost';
import { remoteText } from './projectLocation';
import { tutorialName } from './useRecentProjects';

export type TodayCalls = Pick<
  ContextType<typeof GitContext>,
  | 'getLocalFolders'
  | 'openLocalRepo'
  | 'locateLocalRepo'
  | 'openSandbox'
  | 'deleteRecentProject'
>;

/** What the author wanted to open when another tab had the storage. */
export type Opening =
  | { type: 'sandbox' }
  | { type: 'folder' }
  | { type: 'recent'; id: string };

/** The list writes this in place of an address when a project has none. */
const noRemote = 'No remote URL';

/** The desktop app gives a missing folder no error of its own, only this text. */
const missingFolder = 'Could not find dir';

/** Says what the author can do about an error of today's calls. */
function hostError(error: unknown, isDesktop: boolean): HostError {
  const loadProblem = appLoadProblem(error);
  if (loadProblem) return { reason: 'other', detail: loadProblem };
  if (error instanceof FolderPermissionError) {
    return { reason: 'denied', folderName: error.folderName };
  }
  if (error instanceof FolderUnavailableError && error.reason !== 'busy') {
    return {
      reason: error.reason === 'missing' ? 'not-found' : 'stalled',
      folderName: error.folderName,
    };
  }
  const refusal = projectRefusalMessage(error);
  if (refusal) return { reason: 'unreadable', detail: refusal };
  if (isDesktop && errorMessage(error) === missingFolder) {
    return { reason: 'not-found' };
  }
  console.error(error);
  return { reason: 'other', detail: errorMessage(error, '') || undefined };
}

/**
 * Answers the Recent projects screen with the calls that the app has today.
 * Those calls change the view themselves when a project is open, and they cannot
 * be stopped.
 * @param calls Gives the newest calls, because they change with every render
 * while the host has to stay the same object.
 */
export function todayProjectHost(
  calls: () => TodayCalls,
  {
    isDesktop,
    onHeld,
  }: {
    isDesktop: boolean;
    /** Hears what could not be opened because another tab has the storage. */
    onHeld: (opening: Opening) => void;
  },
): ProjectHost {
  /** Ends the questions of each request that runs. */
  const running = new Map<string, () => void>();
  const listed = new Map<string, RecentEntry>();

  const folder = (name: string): Destination =>
    isDesktop
      ? { kind: 'desktop', folderName: name, fullPath: '' }
      : { kind: 'folder', folderName: name };

  const entryOf = (meta: DirMeta): RecentEntry => ({
    ref: { kind: 'shortcut', id: meta.id },
    name: meta.name,
    destination: folder(meta.name),
    lastOpened: meta.lastAccessed,
    createdAt: meta.createdAt,
    addedAt: meta.addedAt,
    remoteUrl:
      meta.remoteUrl === noRemote ? undefined : remoteText(meta.remoteUrl),
    pinned: false,
    access: meta.isValid ? 'ready' : 'needs-permission',
  });

  /** Today's calls do not say which folder was picked, so its name stays empty. */
  const infoOf = (id: string): ProjectInfo => ({
    projectId: id,
    name: listed.get(id)?.name ?? '',
    destination: listed.get(id)?.destination ?? folder(''),
  });

  /**
   * Runs one of today's calls. A question of the call becomes an outcome, and
   * its answer gives the next outcome of the same call.
   */
  const run = (
    { requestId }: HostRequest,
    opening: Opening,
    project: ProjectInfo,
    call: (ask: (prompt: Prompt) => Promise<boolean>) => Promise<void>,
  ): Promise<Outcome<ProjectInfo>> => {
    const scope = { requestId, projectId: project.projectId };
    let isCancelled = false;
    let decline: () => void = () => undefined;
    let show: (outcome: Outcome<ProjectInfo>) => void;
    const next = () =>
      new Promise<Outcome<ProjectInfo>>((resolve) => {
        show = resolve;
      });

    const ask = (prompt: Prompt) =>
      new Promise<boolean>((resolve) => {
        // Nobody is left to answer after a cancel.
        if (isCancelled) {
          resolve(false);
          return;
        }
        decline = () => resolve(false);
        show({
          ...scope,
          kind: 'needs-answer',
          prompt,
          answer: (given) => {
            const following = next();
            resolve(given !== 'cancel');
            return Promise.race([following, ended]);
          },
        });
      });

    running.set(requestId, () => {
      isCancelled = true;
      decline();
    });
    const first = next();
    // The call starts at once, because the browser shows its folder window only
    // right after a click.
    const ended = (async () => call(ask))()
      .then(
        (): Outcome<ProjectInfo> => ({
          ...scope,
          kind: 'done',
          value: project,
        }),
        (error: unknown): Outcome<ProjectInfo> => {
          const isAborted = hasErrorName(error, 'AbortError');
          // The tutorial asks nothing, so only the browser can have ended it.
          const isStopped = isAborted && opening.type === 'sandbox';
          if (isAborted && !isStopped) {
            return { ...scope, kind: 'cancelled' };
          }
          if (error instanceof StorageHeldError) {
            // A screen that has gone away shows nothing about the other tab.
            if (!isCancelled) onHeld(opening);
            return { ...scope, kind: 'cancelled' };
          }
          return {
            ...scope,
            kind: 'failed',
            error: hostError(
              isStopped ? new StorageStoppedError() : error,
              isDesktop,
            ),
            cleanedUp: 'unknown',
          };
        },
      )
      .finally(() => running.delete(requestId));
    return Promise.race([first, ended]);
  };

  return {
    recent: async () => {
      const entries = (await calls().getLocalFolders()).map(entryOf);
      listed.clear();
      for (const entry of entries) {
        if (entry.ref.kind === 'shortcut') listed.set(entry.ref.id, entry);
      }
      return entries;
    },
    // Today's app knows no such lists, so the screen shows only the shortcuts.
    browserProjects: async () => [],
    desktopProjects: async () => [],
    storageHealth: async () => ({ persisted: false, level: 'ok' }),

    open: (target, request) => {
      switch (target.kind) {
        case 'tutorial':
          return run(
            request,
            { type: 'sandbox' },
            {
              projectId: 'tutorial',
              name: tutorialName,
              destination: { kind: 'browser' },
            },
            () => calls().openSandbox(),
          );
        case 'pick-folder':
          return run(
            request,
            { type: 'folder' },
            infoOf('pick-folder'),
            (ask) =>
              calls().openLocalRepo(undefined, (environment) =>
                ask({ kind: 'compatibility', environment }),
              ),
          );
        case 'shortcut':
          return run(
            request,
            { type: 'recent', id: target.id },
            infoOf(target.id),
            (ask) =>
              calls().openLocalRepo(target.id, (environment) =>
                ask({ kind: 'compatibility', environment }),
              ),
          );
        case 'browser':
          // This host lists no browser project, so the screen cannot ask for one.
          return Promise.reject(new Error('No browser project is listed.'));
      }
    },

    locate: (id, request) =>
      run(request, { type: 'recent', id }, infoOf(id), (ask) =>
        calls().locateLocalRepo(
          id,
          ({ name, courses }) =>
            ask({
              kind: 'confirm-project',
              found: `the project ${name}`,
              courses,
            }),
          (environment) => ask({ kind: 'compatibility', environment }),
        ),
      ),

    forget: async (id, { requestId }) => {
      const scope = { requestId, projectId: id };
      try {
        await calls().deleteRecentProject(id);
        return { ...scope, kind: 'done', value: undefined };
      } catch (error) {
        return {
          ...scope,
          kind: 'failed',
          error: hostError(error, isDesktop),
          cleanedUp: 'unknown',
        };
      }
    },

    // A call that runs goes on. Only its question ends, with a no.
    cancel: (requestId) => running.get(requestId)?.(),
  };
}
