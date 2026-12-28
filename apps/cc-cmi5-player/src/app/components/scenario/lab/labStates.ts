export type LabStateKind =
  | 'starting'
  /** It is on its way up or down, and nothing says which. */
  | 'busy'
  | 'ready'
  | 'stopping'
  | 'stopped'
  | 'ended'
  /** It never got ready. */
  | 'failed'
  /** It does not work now, and may have worked before. */
  | 'broken'
  | 'unknown';

export interface LabState {
  kind: LabStateKind;
  text: string;
  /** What the service says about it, shown as it is. */
  detail?: string;
}

const texts: Record<LabStateKind, string> = {
  starting: 'Starting',
  busy: 'In progress',
  ready: 'Ready',
  stopping: 'Stopping',
  stopped: 'Stopped',
  ended: 'Ended',
  failed: 'Could not start',
  broken: 'Not working',
  unknown: 'State not known',
};

function labState(kind: LabStateKind, message?: string | null): LabState {
  const detail = (kind !== 'ready' && message?.trim()) || undefined;
  return { kind, text: texts[kind], detail };
}

/** How far this page has seen a lab come. */
export type LabProgress = 'unseen' | 'starting' | 'ready';

export function labProgress(before: LabProgress, status?: string): LabProgress {
  if (before === 'ready' || status === 'Ready') return 'ready';
  // A lab that is not ready may have worked before this page was opened.
  return status === 'Creating' ? 'starting' : before;
}

/** The state of a lab. Only one that was seen starting is said not to have started. */
export function scenarioState(
  { status, message }: { status?: string; message?: string | null },
  progress: LabProgress = 'unseen',
): LabState {
  switch (status) {
    case 'Creating':
    case 'NotReady':
      return labState('starting', message);
    case 'Ready':
      return labState('ready');
    case 'Error':
      return labState(progress === 'starting' ? 'failed' : 'broken', message);
    case 'Stopped':
    case 'Deleting':
      return labState('ended', message);
    default:
      return labState('unknown', message);
  }
}

const machineKinds = new Map<string | undefined, LabStateKind>([
  // A new machine has no word yet. That is not the same as a missing one.
  ['', 'starting'],
  ['Provisioning', 'starting'],
  ['Starting', 'starting'],
  ['WaitingForVolumeBinding', 'starting'],
  ['ErrorUnschedulable', 'starting'],
  ['Running', 'ready'],
  ['Stopping', 'stopping'],
  ['Terminating', 'stopping'],
  ['Stopped', 'stopped'],
  ['Paused', 'stopped'],
  ['ErrImagePull', 'failed'],
  ['DataVolumeError', 'failed'],
  ['ErrorPvcNotFound', 'failed'],
  ['CrashLoopBackoff', 'broken'],
  ['ImagePullBackoff', 'broken'],
]);

/** The states of a machine that runs and is not ready for use. */
const runningKinds = new Map<string, LabStateKind>([
  ['Creating', 'starting'],
  ['NotReady', 'starting'],
  ['Error', 'broken'],
]);

export function machineState({
  kubevirtVmStatus,
  kubevirtVmMessage,
  status,
  message,
}: {
  kubevirtVmStatus?: string;
  kubevirtVmMessage?: string | null;
  status?: string;
  message?: string | null;
}): LabState {
  const kind = machineKinds.get(kubevirtVmStatus) ?? 'unknown';
  if (kind === 'ready' && status && status !== 'Ready') {
    return labState(runningKinds.get(status) ?? 'unknown', message);
  }
  // This one waits for room. It is no error, and its text reads like one.
  if (kubevirtVmStatus === 'ErrorUnschedulable') return labState(kind);
  return labState(kind, kubevirtVmMessage);
}

/** A container on its way up or down reports an error with one of these texts. */
const isInProgress = (message?: string | null) =>
  message === 'Reconcile started' || message?.startsWith('Pod ');

export function containerState({
  status,
  message,
}: {
  status?: string;
  message?: string | null;
}): LabState {
  switch (status) {
    case 'Creating':
    case 'NotReady':
      return labState('starting', message);
    case 'Ready':
      return labState('ready');
    case 'Stopped':
      return labState('stopped', message);
    case 'Error':
      return labState(isInProgress(message) ? 'busy' : 'broken', message);
    default:
      return labState('unknown', message);
  }
}
