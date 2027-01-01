import Cmi5 from '@xapi/cmi5';
import { refreshLoggingConfig } from '../../debug';
import { cmi5Instance } from '../../session/cmi5';
import { PlayerCmi5 } from '../../session/PlayerCmi5';
import { installFakeClock } from './fakeClock';
import { createFakeStore, createStoreClient } from './fakeStore';

export const activityId = 'https://example.com/course';

export function startLearner({
  masteryScore,
  registration = '11111111-2222-4333-8444-555555555555',
  isTest = false,
  usePlayer = false,
  progress = async () => undefined,
}: {
  masteryScore?: number;
  registration?: string;
  isTest?: boolean;
  usePlayer?: boolean;
  progress?: (percent: number) => Promise<unknown>;
}) {
  localStorage.setItem(
    'cmi5-player-logging-config',
    JSON.stringify({ enabled: false }),
  );
  refreshLoggingConfig();
  const clock = installFakeClock();
  const lms = createFakeStore();
  const realFetch = globalThis.fetch;
  const xapi = createStoreClient();
  const launchData = {
    launchMode: 'Normal',
    contextTemplate: { extensions: {}, contextActivities: {} },
    masteryScore,
  };
  const actor: { objectType: string; mbox?: string; openid?: string } = {
    objectType: 'Agent',
    mbox: 'mailto:learner@example.com',
  };
  const launchParameters = {
    fetch: isTest ? 'test' : 'https://lms.example.com/launch',
    actor,
    activityId,
    registration,
  };
  const client = usePlayer ? PlayerCmi5.prototype : Cmi5.prototype;
  const offline = usePlayer && isTest;
  Object.assign(cmi5Instance, {
    xapi: offline ? null : xapi,
    launchData: offline ? undefined : launchData,
    launchParameters,
    initializedDate: new Date(),
    getLaunchData: () => (offline ? undefined : launchData),
    getLaunchParameters: () => launchParameters,
    progress,
    complete: client.complete,
    pass: client.pass,
    sendXapiStatement: (
      statement: Parameters<Cmi5['sendXapiStatement']>[0],
      options?: Parameters<Cmi5['sendXapiStatement']>[1],
    ) =>
      xapi.sendStatement({
        statement: usePlayer
          ? (options?.transform?.(statement) ?? statement)
          : statement,
      }),
  });
  return {
    clock,
    lms,
    launchData,
    launchParameters,
    end: async (waitMs = 0) => {
      lms.disconnectAll();
      await clock.settle();
      if (waitMs) await clock.advance(waitMs);
      globalThis.fetch = realFetch;
      clock.restore();
    },
  };
}
