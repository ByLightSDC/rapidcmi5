import { learnerLayout } from '@rapid-cmi5/ui';
import { useContext, useId, type MouseEvent } from 'react';
import Box from '@mui/material/Box';
import {
  ConsoleIcon,
  ConsoleLabel,
  consoleTitle,
  consoleType,
} from '../lab/ConsoleLabel';
import {
  DeployedRangeConsole,
  DeployedRangeConsoleStatusEnum,
} from '@rapid-cmi5/range-api-client';
import { activityActionColour } from '../../../styles/activityAction';
import { LabTextButton } from '../lab/LabButton';
import { ConnectionDot } from '../lab/LabStateLine';
import { LabDetail } from '../lab/LabCard';
import {
  ConsoleContext,
  ScenarioActivityIdContext,
  type ConsoleKind,
} from './ConsoleContext';

type tProps = {
  addConsoleWindow: (
    connectionId: string,
    connectionType: string,
    connectionUrl: string,
    title: string,
    resizeMethod: string | null | undefined,
    protocol: string | null,
    overrideRangeId?: string,
    overrideScenarioId?: string,
    activityId?: string,
    kind?: ConsoleKind,
  ) => void;
  closeConsole: (connectionId: string) => void;
  isConsoleReady: (status?: DeployedRangeConsoleStatusEnum) => boolean;
  rangeOSConsole: Partial<DeployedRangeConsole>;
  /** The machine or the container that the console belongs to. */
  machine: string;
  /** True when the machine offers more than one console. */
  multiple?: boolean;
  /** An open console can be hidden behind the lesson or behind another one. */
  place: 'closed' | 'hidden' | 'inSight';
  overrideRangeId?: string;
  overrideScenarioId?: string;
};

const actions = {
  closed: 'Open console',
  hidden: 'Show console',
  inSight: 'Close console',
};

/** Opens the console of a machine, brings it back, or closes it. */
export function ConsoleButton({
  addConsoleWindow,
  closeConsole,
  isConsoleReady,
  rangeOSConsole,
  machine,
  multiple,
  place,
  overrideRangeId,
  overrideScenarioId,
}: tProps) {
  const { name, details, message, status, protocol, url, parameters } =
    rangeOSConsole;
  const { connectionId, connectionType } = details ?? {};
  const isContainer = Boolean(rangeOSConsole.rangeContainer);
  const reasonId = useId();
  const activityId = useContext(ScenarioActivityIdContext);
  const { connected } = useContext(ConsoleContext);

  // An open console works on, whatever the service says about new ones.
  const isDisabled =
    place === 'closed' &&
    !(
      isConsoleReady(status) &&
      connectionId &&
      connectionType &&
      protocol &&
      url
    );

  const onClick = (event: MouseEvent) => {
    event.stopPropagation();
    // The second click of a double click would undo the first.
    if (event.detail > 1 || !connectionId) return;
    if (place === 'inSight') {
      closeConsole(connectionId);
      return;
    }
    // An open console needs only its connection to come back. The button is off
    // while anything else is missing for a new one.
    addConsoleWindow(
      connectionId,
      connectionType ?? '',
      url ?? '',
      name || protocol || '',
      parameters?.resizeMethod,
      protocol ?? null,
      overrideRangeId,
      overrideScenarioId,
      activityId,
      isContainer ? 'container' : 'machine',
    );
  };

  const type = consoleType(protocol);
  const subject = [consoleTitle(name, protocol), type, machine]
    .filter(Boolean)
    .join(', ');
  const label = `${actions[place]} ${subject}`;
  return (
    <Box
      sx={{
        maxWidth: '100%',
        minWidth: multiple
          ? 0
          : `min(100%, ${learnerLayout.lab.buttonWidth}px)`,
        [learnerLayout.phone.query]: { width: multiple ? 'auto' : '100%' },
      }}
    >
      <LabTextButton
        variant="outlined"
        data-testid="scenario-console-button"
        data-console-id={connectionId}
        aria-label={label}
        title={multiple ? label : undefined}
        aria-describedby={isDisabled ? reasonId : undefined}
        sx={{
          width: '100%',
          paddingInline: 2,
          borderColor: 'var(--rc-field-border)',
          whiteSpace: 'normal',
          color: activityActionColour,
          ...(place === 'inSight' && {
            color: 'text.primary',
            bgcolor: 'action.selected',
          }),
        }}
        disabled={isDisabled}
        onClick={onClick}
      >
        {multiple && connectionId && connected.has(connectionId) && (
          <ConnectionDot connected />
        )}
        {multiple && (name?.trim() || type) ? (
          <ConsoleLabel name={name} protocol={protocol} />
        ) : (
          <>
            <ConsoleIcon type={type} />
            {actions[place]}
          </>
        )}
      </LabTextButton>
      {isDisabled && (
        <Box sx={{ width: 0, minWidth: '100%' }}>
          <LabDetail id={reasonId}>
            {['The console is not available.', message?.trim()]
              .filter(Boolean)
              .join('\n')}
          </LabDetail>
        </Box>
      )}
    </Box>
  );
}

export default ConsoleButton;
