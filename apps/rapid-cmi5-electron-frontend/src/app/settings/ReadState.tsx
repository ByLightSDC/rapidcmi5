import { type ReactNode, useContext } from 'react';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import { CircleAlert } from 'lucide-react';
import { ButtonMinorUi } from '@rapid-cmi5/ui';
import {
  type SettingName,
  UserConfigContext,
} from '../contexts/UserConfigContext';
import { reasonOf } from './settingsChecks';

/** Says that a setting is being read, or why it could not be. */
export function ReadState({
  setting,
  title,
}: {
  setting: SettingName;
  title: string;
}) {
  const { reads, readAgain } = useContext(UserConfigContext);
  const read = reads[setting];
  if (read.state === 'failed') {
    return (
      <Stack sx={{ gap: 'var(--rc-row)', alignItems: 'flex-start' }}>
        <Problem>This could not be read. {reasonOf(read.error)}</Problem>
        <ButtonMinorUi onClick={() => readAgain(setting)}>
          Try again
        </ButtonMinorUi>
      </Stack>
    );
  }
  return read.state === 'loading' ? (
    <CircularProgress size={24} aria-label={`Reading ${title}`} />
  ) : null;
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <Alert
      severity="error"
      icon={<CircleAlert size={20} />}
      sx={{ width: '100%', overflowWrap: 'anywhere' }}
    >
      {children}
    </Alert>
  );
}
