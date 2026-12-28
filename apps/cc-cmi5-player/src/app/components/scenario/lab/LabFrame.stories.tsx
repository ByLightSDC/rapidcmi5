import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider, useTheme } from '@mui/material/styles';
import { playerDarkTheme, playerLightTheme } from '../../../styles/playerTheme';
import { LabDemo, machine, service, type LabDemoProps } from './LabDemo';
import type { LabConnection } from './labTypes';

/** The look of the player, in the mode of the toolbar. */
function Story(props: LabDemoProps) {
  const { mode } = useTheme().palette;
  return (
    <ThemeProvider theme={mode === 'dark' ? playerDarkTheme : playerLightTheme}>
      <CssBaseline />
      <LabDemo {...props} />
    </ThemeProvider>
  );
}

const inState = (connection: LabConnection) => () => (
  <Story machines={[machine('desktop', 'Workstation 01', connection)]} />
);

export default {
  title: 'Player/Lab window',
  parameters: { layout: 'fullscreen' },
};

export const Docked = { render: () => <Story /> };
export const Floating = { render: () => <Story view="floating" /> };
export const Empty = {
  render: () => <Story view="floating" machines={[]} />,
};
export const Full = { render: () => <Story view="full" /> };
export const OwnTab = { render: () => <Story view="tab" /> };
export const Narrow = { render: () => <Story narrow /> };
export const FullScreen = { render: () => <Story fullScreen /> };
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
    <Story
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
    <Story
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
