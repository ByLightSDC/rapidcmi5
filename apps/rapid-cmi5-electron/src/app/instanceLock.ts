import type { App } from 'electron';

/** What an updated app sends to the app it waits for. */
const waitingForUpdate = { waitingForUpdate: true };

/** Whether a second start is an updated app that waits for this one to end. */
export function isWaitingForUpdate(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    'waitingForUpdate' in data &&
    data.waitingForUpdate === true
  );
}

/** Stops this process for a time. Nothing else runs yet when it is called. */
const pause = (ms: number) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Takes the lock that only one app of a profile holds. On Linux the updater
 * starts the new version before the old one has ended, and marks it in the
 * environment. Only that start waits for the old one, which holds the lock
 * until its process ends. Any other second start gives up at once.
 */
export function takeInstanceLock(
  app: Pick<App, 'requestSingleInstanceLock'>,
  patience = 15_000,
): boolean {
  if (process.env.APPIMAGE_SILENT_INSTALL !== 'true')
    return app.requestSingleInstanceLock();
  const end = Date.now() + patience;
  while (!app.requestSingleInstanceLock(waitingForUpdate)) {
    if (Date.now() >= end) return false;
    pause(200);
  }
  return true;
}
