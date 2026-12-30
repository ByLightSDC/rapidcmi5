import { controlSizes, learnerLayout } from '@rapid-cmi5/ui';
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
  // A resource being deleted no longer needs a row or a group heading.
  const stays = ({ status }: { status?: string }) => status !== 'Deleting';
  const vms = machines.filter(stays);
  const services = containers.filter(stays);
  const compact = vms.length <= 1 && services.length <= 1;
  const rowOf = (
    { uuid = '', name = '' }: { uuid?: string; name?: string },
    state: LabState,
    icon: ReactNode,
    kind: string,
  ) => (
    <LabMachineRow
      key={uuid}
      kind={compact ? kind : undefined}
      name={name}
      icon={icon}
      state={state}
      consoles={consolesOf(uuid)}
      rangeId={rangeId}
      scenarioId={scenarioId}
    />
  );
  const iconOf = (type: unknown, usual: ReactNode) =>
    typeof type === 'string' && type ? getVmImageIcon(type) : usual;
  return (
    <>
      {consoleLoad?.state === 'failed' && (
        <LabFailure onRetry={consoleLoad.retry}>
          Could not load the consoles.
        </LabFailure>
      )}
      <LabList
        compact={compact}
        testId={queryKeyRangeResourceVMs}
        label="Machines"
        what="machines"
        none="No VMs Found"
        load={loads[Topic.ResourceVM]}
      >
        {vms.map((machine) =>
          rowOf(
            machine,
            machineState(machine),
            iconOf(
              machine.vmImage?.bootDetails?.meta?.iconType,
              <Monitor size={controlSizes.icon} />,
            ),
            'Virtual machine',
          ),
        )}
      </LabList>
      <LabList
        compact={compact}
        testId={queryKeyRangeResourceContainers}
        label="Containers"
        what="containers"
        none="No Containers Found"
        load={loads[Topic.ResourceContainer]}
      >
        {services.map((container) =>
          rowOf(
            container,
            containerState(container),
            iconOf(container.chartIcon, <Server size={controlSizes.icon} />),
            'Container',
          ),
        )}
      </LabList>
    </>
  );
}

const divider = { mt: 2, pt: 2, borderTop: 1, borderColor: 'divider' };

function LabList({
  compact,
  testId,
  label,
  what,
  none,
  load,
  children,
}: {
  compact: boolean;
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
        <Box sx={{ '& + &': compact ? divider : { mt: 2 } }}>
          {!compact && (
            <Typography
              id={labelId}
              color="text.secondary"
              variant="body2"
              sx={{ fontWeight: 600, mb: 1, fontSize: controlSizes.text }}
            >
              {label}
            </Typography>
          )}
          <Box
            role="list"
            aria-label={compact ? label : undefined}
            aria-labelledby={compact ? undefined : labelId}
            data-testid={testId}
          >
            {children}
          </Box>
        </Box>
      )}
    </>
  );
}

function LabMachineRow({
  kind,
  name,
  icon,
  state,
  consoles,
  rangeId,
  scenarioId,
}: {
  kind?: string;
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
  const detail = [kind, consoles.length === 1 && consoles[0].protocol]
    .filter(Boolean)
    .join(' · ');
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
        columnGap: `${learnerLayout.lab.machineGap}px`,
        rowGap: 1,
        '& + &': divider,
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          display: 'grid',
          placeItems: 'center',
          flex: 'none',
          boxSizing: 'border-box',
          width: learnerLayout.lab.machine,
          height: learnerLayout.lab.machine,
          border: 1,
          borderColor: 'divider',
          '& svg.lucide': { strokeWidth: controlSizes.stroke },
          bgcolor: 'var(--rc-subtle)',
          borderRadius: `${learnerLayout.lab.machineRadius}px`,
          color: 'var(--rc-text)',
        }}
      >
        {icon}
      </Box>
      <Box sx={{ flex: '1 1 9em', minWidth: 0 }}>
        <Typography
          color="text.primary"
          variant="body2"
          sx={{
            fontWeight: 600,
            lineHeight: 'var(--rc-prose-leading)',
            overflowWrap: 'anywhere',
          }}
        >
          {name}
        </Typography>
        <Box display="flex" alignItems="center" flexWrap="wrap" columnGap={1}>
          {detail && (
            <Typography
              variant="caption"
              fontSize={learnerLayout.detailText}
              lineHeight={learnerLayout.lab.detailLeading}
              color="text.secondary"
            >
              {detail}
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
            [learnerLayout.phone.query]: { width: '100%', mt: 0.5 },
            minWidth: `min(100%, ${learnerLayout.lab.buttonWidth}px)`,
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
