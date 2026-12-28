import { useLayoutEffect } from 'react';
import type { UseQueryResult } from 'react-query';
import type { Topic } from '@rapid-cmi5/range-data-access';

/** How far the player is with a list or a record of a lab. */
export interface LabLoad {
  state: 'loading' | 'failed' | 'loaded';
  retry: () => void;
}

/** What is not in here was not asked for yet. */
export type LabLoads = Partial<Record<Topic, LabLoad>>;

export type ReportLoad = (topic: Topic, load: LabLoad) => void;

/** Tells the lab block how a request is going, and how to repeat it. */
export function useReportLoad(
  topic: Topic,
  {
    isSuccess,
    isError,
    data,
    refetch,
  }: Pick<UseQueryResult, 'isSuccess' | 'isError' | 'data' | 'refetch'>,
  report: ReportLoad,
) {
  // A list that is here stays, because live updates keep it current.
  const isHere = isSuccess || data !== undefined;
  const state = isHere ? 'loaded' : isError ? 'failed' : 'loading';
  // Before the page is painted, or a failure that is over would show for a moment.
  useLayoutEffect(() => {
    report(topic, { state, retry: () => refetch() });
  }, [topic, state, refetch, report]);
}
