import { useState, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import type { SxProps } from '@mui/material/styles';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { Clock, ListChecks, Monitor, RefreshCw } from 'lucide-react';
import { ButtonMinorUi, controlSizes } from '@rapid-cmi5/ui';
import { activityActionColour } from '../../../styles/activityAction';
import TimeClock from '../TimeClock';
import { type LabIcon } from './LabButton';
import type { LabState } from './labStates';
import { LabStateWord } from './LabStateWord';

/** The frame of a lab in the lesson. The soft part on top names the lab. */
export function LabCard({
  Icon,
  overline,
  header,
  children,
  sx,
  testId,
}: {
  Icon: LabIcon;
  overline: string;
  header: ReactNode;
  children: ReactNode;
  sx?: SxProps;
  testId?: string;
}) {
  return (
    <Box
      data-testid={testId}
      sx={{
        ...sx,
        padding: 0,
        borderRadius: 'var(--rc-panel-radius)',
        overflow: 'hidden',
        border: 'var(--rc-learner-rule)',
        boxShadow: 'var(--rc-shadow)',
      }}
    >
      <Box
        sx={{
          paddingInline: { xs: 2, sm: 3 },
          paddingBlock: { xs: 2, sm: 2.5 },
          borderBottom: 1,
          borderColor: 'divider',
          backgroundColor: 'var(--rc-tint)',
        }}
      >
        <Typography
          color="var(--rc-link)"
          variant="body2"
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            marginBottom: 0.5,
            fontWeight: 600,
          }}
        >
          <Icon size={controlSizes.smallIcon} />
          {overline}
        </Typography>
        {header}
      </Box>
      <Box
        sx={{
          paddingInline: { xs: 2, sm: 3 },
          paddingBlock: { xs: 1.5, sm: 2 },
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

/** The name of the lab, its state and its clock. */
export function LabHead({
  name,
  state,
  note,
  startedAt,
  testId,
  dotTestId,
  status,
}: {
  name: string;
  state?: LabState;
  /** Says how old the state is when nothing keeps it current. */
  note?: string;
  startedAt?: string;
  testId: string;
  dotTestId?: string;
  /** The word of the service, which the tests wait for. */
  status?: string;
}) {
  const [hasClock, setHasClock] = useState(false);
  const clockLabel = hasClock ? 'Hide Clock' : 'Show Clock';
  return (
    <Box data-testid={testId} data-scenario-status={status}>
      <LabName name={name} />
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: 1.5,
          minHeight: 'var(--rc-control-height)',
        }}
      >
        {state && <LabStateWord state={state} isRead dotTestId={dotTestId} />}
        {state && note && (
          <Typography color="text.secondary" variant="body2">
            {note}
          </Typography>
        )}
        <Tooltip arrow enterDelay={500} enterNextDelay={500} title={clockLabel}>
          <IconButton
            aria-label={clockLabel}
            onClick={() => setHasClock(!hasClock)}
            sx={{
              color: 'text.secondary',
              '@media (pointer: coarse)': {
                minWidth: 'var(--rc-touch-height)',
                minHeight: 'var(--rc-touch-height)',
              },
            }}
          >
            <Clock size={controlSizes.icon} />
          </IconButton>
        </Tooltip>
        {hasClock && <TimeClock startDateStr={startedAt ?? ''} />}
      </Box>
      {state?.detail && <LabDetail>{state.detail}</LabDetail>}
    </Box>
  );
}

export function LabName({ name }: { name: string }) {
  return (
    <Typography
      color="text.primary"
      variant="h3"
      fontSize="var(--rc-prose-h2)"
      sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}
    >
      {name}
    </Typography>
  );
}

/** What the service says about a state. */
export function LabDetail({ id, children }: { id?: string; children: string }) {
  return (
    <Typography
      id={id}
      color="text.secondary"
      variant="body2"
      sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}
    >
      {children}
    </Typography>
  );
}

/** The two parts of a lab. The count shows once the tasks are known. */
export function LabTabs({
  tab,
  onChange,
  tasks,
}: {
  tab: number;
  onChange: (tab: number) => void;
  tasks?: { done: number; total: number };
}) {
  const isDone = tasks && tasks.done === tasks.total;
  return (
    <Tabs
      aria-label="Scenario Tabs"
      value={tab}
      onChange={(_event, next: number) => onChange(next)}
      variant="scrollable"
      className="lab-tabs"
    >
      <Tab
        icon={<Monitor size={controlSizes.smallIcon} />}
        iconPosition="start"
        label="Consoles"
      />
      <Tab
        icon={<ListChecks size={controlSizes.smallIcon} />}
        iconPosition="start"
        label={
          tasks && tasks.total > 0 ? (
            <span>
              Autograders{' '}
              <Box
                component="span"
                sx={{
                  marginInlineStart: 0.5,
                  paddingInline: 0.75,
                  backgroundColor: 'var(--rc-tint)',
                  color: isDone ? 'success.main' : 'var(--rc-link)',
                  borderRadius: 'var(--rc-control-radius)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {tasks.done}/{tasks.total}
              </Box>
            </span>
          ) : (
            'Autograders'
          )
        }
      />
    </Tabs>
  );
}

/** Says that work is going on. */
export function LabLoading({
  children,
  isRead = false,
}: {
  children: string;
  isRead?: boolean;
}) {
  return (
    <Box
      role={isRead ? 'status' : undefined}
      sx={{ display: 'flex', alignItems: 'center', gap: 1.5, paddingBlock: 1 }}
    >
      <CircularProgress size={controlSizes.smallIcon} thickness={5} />
      <Typography color="text.secondary" variant="body2">
        {children}
      </Typography>
    </Box>
  );
}

/** A request that failed, which the learner can repeat. */
export function LabFailure({
  children,
  onRetry,
  testId,
}: {
  children: string;
  onRetry: () => void;
  testId?: string;
}) {
  return (
    <Alert
      data-testid={testId}
      severity="error"
      sx={{ backgroundColor: 'transparent', borderStyle: 'none' }}
    >
      <AlertTitle>{children}</AlertTitle>
      <ButtonMinorUi
        startIcon={<RefreshCw size={controlSizes.smallIcon} />}
        sxProps={{
          color: activityActionColour,
          '@media (pointer: coarse)': { minHeight: 'var(--rc-touch-height)' },
        }}
        onClick={onRetry}
      >
        Try Again
      </ButtonMinorUi>
    </Alert>
  );
}
