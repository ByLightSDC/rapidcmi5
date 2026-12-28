import {
  containerState,
  labProgress,
  machineState,
  scenarioState,
  type LabProgress,
} from './labStates';

const words = ({ kind, text }: ReturnType<typeof scenarioState>) => [
  kind,
  text,
];

describe('the state of a lab', () => {
  it.each([
    ['Creating', 'starting', 'Starting'],
    ['NotReady', 'starting', 'Starting'],
    ['Ready', 'ready', 'Ready'],
    ['Error', 'broken', 'Not working'],
    ['Stopped', 'ended', 'Ended'],
    ['Deleting', 'ended', 'Ended'],
    ['Unknown', 'unknown', 'State not known'],
    ['A new word', 'unknown', 'State not known'],
    [undefined, 'unknown', 'State not known'],
  ])('is told for "%s"', (status, kind, text) => {
    expect(words(scenarioState({ status }))).toEqual([kind, text]);
  });

  it.each([
    [[], 'Not working'],
    [['Creating'], 'Could not start'],
    [['NotReady', 'Unknown'], 'Not working'],
    [['Creating', 'Ready'], 'Not working'],
    [['Ready', 'NotReady'], 'Not working'],
    [['Unknown'], 'Not working'],
  ])('after %j tells an error as "%s"', (seen, text) => {
    const progress = seen.reduce<LabProgress>(labProgress, 'unseen');
    const record = { status: 'Error', message: ' Made-up reason ' };
    const { text: told, detail } = scenarioState(record, progress);
    expect([told, detail]).toEqual([text, 'Made-up reason']);
  });

  it.each(['Creating', 'NotReady', 'Stopped', 'Unknown'])(
    'comes with the text of the service for "%s"',
    (status) => {
      const record = { status, message: 'Made-up reason' };
      expect(scenarioState(record).detail).toBe('Made-up reason');
    },
  );
});

describe('the state of a machine', () => {
  it.each([
    ['Provisioning', 'Starting'],
    ['Starting', 'Starting'],
    ['WaitingForVolumeBinding', 'Starting'],
    ['ErrorUnschedulable', 'Starting'],
    ['Running', 'Ready'],
    ['Stopping', 'Stopping'],
    ['Terminating', 'Stopping'],
    ['Stopped', 'Stopped'],
    ['Paused', 'Stopped'],
    ['ErrImagePull', 'Could not start'],
    ['DataVolumeError', 'Could not start'],
    ['ErrorPvcNotFound', 'Could not start'],
    ['CrashLoopBackoff', 'Not working'],
    ['ImagePullBackoff', 'Not working'],
    ['Migrating', 'State not known'],
    ['', 'Starting'],
    ['constructor', 'State not known'],
    [undefined, 'State not known'],
  ])('is told for "%s"', (kubevirtVmStatus, text) => {
    expect(machineState({ kubevirtVmStatus }).text).toBe(text);
  });

  it.each([
    [undefined, 'Ready', undefined],
    ['Ready', 'Ready', undefined],
    ['Error', 'Not working', 'Second text'],
    ['NotReady', 'Starting', 'Second text'],
    ['Creating', 'Starting', 'Second text'],
    ['Unknown', 'State not known', 'Second text'],
  ])('that runs is told by its other state "%s"', (status, text, detail) => {
    const state = machineState({
      kubevirtVmStatus: 'Running',
      kubevirtVmMessage: 'First text',
      status,
      message: 'Second text',
    });
    expect([state.text, state.detail]).toEqual([text, detail]);
  });

  it('comes with the text of the service unless it is ready or waits for room', () => {
    const detailOf = (kubevirtVmStatus: string, kubevirtVmMessage?: string) =>
      machineState({ kubevirtVmStatus, kubevirtVmMessage }).detail;
    expect(detailOf('CrashLoopBackoff', 'Made-up reason')).toBe(
      'Made-up reason',
    );
    expect(detailOf('Starting', 'Made-up reason')).toBe('Made-up reason');
    expect(detailOf('Stopping', 'Made-up reason')).toBe('Made-up reason');
    expect(detailOf('CrashLoopBackoff', '  ')).toBeUndefined();
    expect(detailOf('Running', 'Made-up reason')).toBeUndefined();
    expect(detailOf('ErrorUnschedulable', 'Made-up reason')).toBeUndefined();
  });
});

describe('the state of a container', () => {
  it.each([
    ['Creating', null, 'Starting'],
    ['NotReady', null, 'Starting'],
    ['Ready', null, 'Ready'],
    ['Stopped', null, 'Stopped'],
    ['Error', 'Reconcile started', 'In progress'],
    ['Error', 'Pod is not there yet', 'In progress'],
    ['Stopped', 'Made-up reason', 'Stopped'],
    ['Error', 'Made-up reason', 'Not working'],
    ['Error', null, 'Not working'],
    ['A new word', null, 'State not known'],
    [undefined, null, 'State not known'],
  ])('is told for "%s" with "%s"', (status, message, text) => {
    const state = containerState({ status, message });
    expect([state.text, state.detail]).toEqual([text, message ?? undefined]);
  });
});
