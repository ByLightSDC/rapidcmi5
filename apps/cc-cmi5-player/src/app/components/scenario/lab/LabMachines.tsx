import { useContext, useId, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { Monitor, Server } from 'lucide-react';
import type {
  DeployedRangeConsole,
  RangeContainer,
  RangeVM,
} from '@rapid-cmi5/range-api-client';
import {
  queryKeyRangeResourceContainers,
  queryKeyRangeResourceVMs,
  Topic,
} from '@rapid-cmi5/range-data-access';
import ConsoleButton from '../console/ConsoleButton';
import { ConsoleContext } from '../console/ConsoleContext';
import { getVmImageIcon } from '../icons/iconConstants';
import { iconSize } from './LabButton';
import { LabDetail, LabFailure, LabLoading } from './LabCard';
import type { LabLoad, LabLoads } from './labLoads';
import { containerState, machineState, type LabState } from './labStates';
import { LabStateWord } from './LabStateWord';

type Console = Partial<DeployedRangeConsole>;

type Machine = Partial<RangeVM> & {
  vmImage?: { bootDetails?: { meta?: { iconType?: string } } };
};

interface LabMachinesProps {
  machines: Machine[];
  containers: Partial<RangeContainer>[];
  consolesOf: (ownerId: string) => Console[];
  loads: LabLoads;
  /** The lab of a team exercise, because one lesson can have several. */
  rangeId?: string;
  scenarioId?: string;
}

/** The machines and the containers of a lab, each with its state and its consoles. */
export function LabMachines({
  machines,
  containers,
  consolesOf,
  loads,
  rangeId,
  scenarioId,
}: LabMachinesProps) {
  const consoleLoad = loads[Topic.ResourceConsole];
  const rowOf = (
    { uuid = '', name = '' }: { uuid?: string; name?: string },
    state: LabState,
    icon: ReactNode,
  ) => (
    <LabMachineRow
      key={uuid}
      name={name}
      icon={icon}
      state={state}
      consoles={consolesOf(uuid)}
      rangeId={rangeId}
      scenarioId={scenarioId}
    />
  );
  const iconOf = (type: unknown, usual: ReactNode) =>
    typeof type === 'string' && type
      ? getVmImageIcon(type, { color: 'currentColor' })
      : usual;
  // One that is being deleted is on its way out of the lab.
  const stays = ({ status }: { status?: string }) => status !== 'Deleting';
  return (
    <>
      {consoleLoad?.state === 'failed' && (
        <LabFailure onRetry={consoleLoad.retry}>
          Could not load the consoles.
        </LabFailure>
      )}
      <LabList
        testId={queryKeyRangeResourceVMs}
        label="Machines"
        what="machines"
        none="No VMs Found"
        load={loads[Topic.ResourceVM]}
      >
        {machines
          .filter(stays)
          .map((machine) =>
            rowOf(
              machine,
              machineState(machine),
              iconOf(
                machine.vmImage?.bootDetails?.meta?.iconType,
                <Monitor size={iconSize} />,
              ),
            ),
          )}
      </LabList>
      <LabList
        testId={queryKeyRangeResourceContainers}
        label="Containers"
        what="containers"
        none="No Containers Found"
        load={loads[Topic.ResourceContainer]}
      >
        {containers
          .filter(stays)
          .map((container) =>
            rowOf(
              container,
              containerState(container),
              iconOf(container.chartIcon, <Server size={iconSize} />),
            ),
          )}
      </LabList>
    </>
  );
}

function LabList({
  testId,
  label,
  what,
  none,
  load,
  children,
}: {
  testId: string;
  label: string;
  /** The name of the list in the middle of a sentence. */
  what: string;
  none: string;
  load?: LabLoad;
  children: ReactNode[];
}) {
  const labelId = useId();
  // A row can arrive by a live update before the list, or without it.
  const hasRows = children.length > 0;
  return (
    <>
      {load?.state === 'failed' && (
        <LabFailure onRetry={load.retry}>
          {`Could not load the ${what}.`}
        </LabFailure>
      )}
      {(!load || load.state === 'loading') && (
        <LabLoading>{`Loading ${what}...`}</LabLoading>
      )}
      {load?.state === 'loaded' && !hasRows && (
        <Alert
          severity="info"
          sx={{ backgroundColor: 'transparent', borderColor: 'transparent' }}
        >
          {none}
        </Alert>
      )}
      {hasRows && (
        <Box sx={{ '& + &': { marginTop: 2 } }}>
          <Typography
            id={labelId}
            color="text.secondary"
            variant="body2"
            sx={{ fontWeight: 600 }}
          >
            {label}
          </Typography>
          <Box role="list" aria-labelledby={labelId} data-testid={testId}>
            {children}
          </Box>
        </Box>
      )}
    </>
  );
}

function LabMachineRow({
  name,
  icon,
  state,
  consoles,
  rangeId,
  scenarioId,
}: {
  name: string;
  icon: ReactNode;
  state: LabState;
  consoles: Console[];
  rangeId?: string;
  scenarioId?: string;
}) {
  const {
    addConsoleWindow,
    closeConsole,
    isConsoleReady,
    consoles: open,
    inSight,
  } = useContext(ConsoleContext);
  const placeOf = (connectionId?: string) => {
    const isOpen = open.some(({ id }) => id === connectionId);
    if (!connectionId || !isOpen) return 'closed';
    return inSight.has(connectionId) ? 'inSight' : 'hidden';
  };
  // Two consoles of one machine can share the protocol, and then their names differ.
  const protocols = new Set(consoles.map(({ protocol }) => protocol));
  const labelOf = (one: Console) => {
    if (consoles.length < 2) return undefined;
    return protocols.size === consoles.length ? one.protocol : one.name;
  };
  return (
    <Box
      role="listitem"
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 1.5,
        rowGap: 1,
        paddingBlock: 1.5,
        '& + &': { borderTop: 1, borderColor: 'divider' },
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          display: 'grid',
          placeItems: 'center',
          flex: 'none',
          width: 'var(--rc-touch-height)',
          height: 'var(--rc-touch-height)',
          bgcolor: 'var(--rc-subtle)',
          borderRadius: 'var(--rc-panel-radius)',
          color: 'text.secondary',
        }}
      >
        {icon}
      </Box>
      <Box sx={{ flex: '1 1 9em', minWidth: 0 }}>
        <Typography
          color="text.primary"
          variant="body2"
          sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}
        >
          {name}
        </Typography>
        <Box display="flex" alignItems="center" flexWrap="wrap" columnGap={1}>
          {consoles.length === 1 && consoles[0].protocol && (
            <Typography variant="caption" color="text.secondary">
              {consoles[0].protocol}
            </Typography>
          )}
          <LabStateWord state={state} />
        </Box>
        {state.detail && <LabDetail>{state.detail}</LabDetail>}
      </Box>
      {consoles.length > 0 && (
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
            marginInlineStart: 'auto',
            maxWidth: '100%',
          }}
        >
          {consoles.map((one, index) => (
            <ConsoleButton
              key={one.uuid ?? index}
              addConsoleWindow={addConsoleWindow}
              closeConsole={closeConsole}
              isConsoleReady={isConsoleReady}
              label={labelOf(one)}
              machine={name}
              overrideRangeId={rangeId}
              overrideScenarioId={scenarioId}
              place={placeOf(one.details?.connectionId)}
              rangeOSConsole={one}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}
