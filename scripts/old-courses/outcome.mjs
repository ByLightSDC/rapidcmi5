/**
 * Says why a finished child process failed, or returns undefined when it ended
 * well. An error to start it, a signal and any status but zero all fail.
 * @param {import('node:child_process').SpawnSyncReturns<unknown>} result
 */
export function failure(result) {
  if (result.error) return result.error.message;
  if (result.signal) return `stopped by ${result.signal}`;
  if (result.status !== 0) return `ended with ${result.status}`;
  return undefined;
}
