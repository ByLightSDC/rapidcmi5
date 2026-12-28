import type { Query } from '@tanstack/react-query';

/**
 * Keeps the last page of a list on screen while the next one loads, as long as
 * both belong to one session. The second part of each key names the session.
 */
export const keepPageOf =
  (session: number) =>
  <Page>(
    page: Page | undefined,
    query: Pick<Query, 'queryKey'> | undefined,
  ): Page | undefined =>
    query?.queryKey[1] === session ? page : undefined;
