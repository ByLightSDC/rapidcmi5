import { LabDemo, machine, service } from './LabDemo';
import type { LabConnection } from './labTypes';

const inState = (connection: LabConnection) => () => (
  <LabDemo machines={[machine('desktop', 'Workstation 01', connection)]} />
);

export default {
  title: 'Player/Lab window',
  parameters: { layout: 'fullscreen' },
};

export const Docked = { render: () => <LabDemo /> };
export const Floating = { render: () => <LabDemo view="floating" /> };
export const Empty = {
  render: () => <LabDemo view="floating" machines={[]} />,
};
export const Full = { render: () => <LabDemo view="full" /> };
export const OwnTab = { render: () => <LabDemo view="tab" /> };
export const Narrow = { render: () => <LabDemo narrow /> };
export const FullScreen = { render: () => <LabDemo fullScreen /> };
export const Connecting = { render: inState({ kind: 'connecting' }) };
export const StillConnecting = {
  render: inState({ kind: 'connecting', slow: true }),
};
export const TryingAgain = {
  render: inState({
    kind: 'lost',
    reason: 'UPSTREAM_TIMEOUT',
    retry: { attempt: 1, of: 3, seconds: 8 },
  }),
};
export const Disconnected = { render: inState({ kind: 'lost' }) };
export const Ended = { render: inState({ kind: 'ended' }) };
export const NarrowDisconnected = {
  render: () => (
    <LabDemo
      narrow
      machines={[
        machine('desktop', 'Workstation 01', { kind: 'lost' }),
        service,
      ]}
    />
  ),
};

/** A team exercise with more machines than one row holds, and long names. */
export const ManyMachines = {
  render: () => (
    <LabDemo
      title="Regional incident response exercise for the second blue team"
      machines={[
        machine('a', 'Domain controller for the northern branch office'),
        machine('b', 'Workstation 02', { kind: 'lost' }),
        service,
        machine('d', 'Mail gateway', { kind: 'connecting' }),
        machine('e', 'File server'),
        machine('f', 'Backup server'),
        machine('g', 'Log collector'),
        machine('h', 'Attacker workstation', { kind: 'ended' }),
      ]}
    />
  ),
};
