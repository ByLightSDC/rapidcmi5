import { controlSizes, learnerLayout } from '@rapid-cmi5/ui';
import { useContext, useId, type MouseEvent } from 'react';
import Box from '@mui/material/Box';
import { Columns2, PanelRightClose } from 'lucide-react';
import {
  DeployedRangeConsole,
  DeployedRangeConsoleStatusEnum,
} from '@rapid-cmi5/range-api-client';
import { activityActionColour } from '../../../styles/activityAction';
import { LabTextButton } from '../lab/LabButton';
import { LabDetail } from '../lab/LabCard';
import { ScenarioActivityIdContext, type ConsoleKind } from './ConsoleContext';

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
  /** Tells the consoles of one machine apart. */
  label?: string;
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
  label,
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

  const text = label ? `${actions[place]} (${label})` : actions[place];
  const Icon = place === 'inSight' ? PanelRightClose : Columns2;
  return (
    <Box
      sx={{
        maxWidth: '100%',
        minWidth: `min(100%, ${learnerLayout.lab.buttonWidth}px)`,
      }}
    >
      <LabTextButton
        variant="outlined"
        data-testid="scenario-console-button"
        data-console-id={connectionId}
        aria-label={`${text} · ${machine}`}
        aria-describedby={isDisabled ? reasonId : undefined}
        sx={{
          width: '100%',
          paddingInline: 2,
          borderColor: 'var(--rc-field-border)',
          whiteSpace: 'normal',
          color: activityActionColour,
        }}
        disabled={isDisabled}
        onClick={onClick}
      >
        <Icon size={controlSizes.smallIcon} />
        {text}
      </LabTextButton>
      {isDisabled && (
        <LabDetail id={reasonId}>
          {['The console is not available.', message?.trim()]
            .filter(Boolean)
            .join('\n')}
        </LabDetail>
      )}
    </Box>
  );
}

export default ConsoleButton;
