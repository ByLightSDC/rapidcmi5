import { useLayoutEffect, useState } from 'react';
import {
  Box,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { Moon, Sun } from 'lucide-react';
import { useDispatch } from 'react-redux';
import {
  controlSizes,
  learnerLayout,
  type ProductPreference,
  resolveMode,
} from '../../../../styles/theme';
import { ModalDialog } from '../../../../modals/ModalDialog';
import { setTheme } from '../../../../redux/commonAppReducer';
import { ToolButton } from '../../../../inputs/buttons/ToolButton';

const sizes = { small: 'Small', default: 'Default', large: 'Large' } as const;
const themes = { system: 'Device', light: 'Light', dark: 'Dark' } as const;
type Size = keyof typeof sizes;

const settingsKey = 'rapidcmi5.player.appearance';

type Preference = { size: Size; theme: ProductPreference };

function storedPreference(): Preference {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(settingsKey) ?? 'null',
    );
    if (
      saved &&
      typeof saved === 'object' &&
      'size' in saved &&
      'theme' in saved
    ) {
      const { size, theme } = saved;
      if (
        (size === 'small' || size === 'default' || size === 'large') &&
        (theme === 'system' || theme === 'light' || theme === 'dark')
      )
        return { size, theme };
    }
  } catch {
    // Storage can be unavailable in an embedded lesson.
  }
  return { size: 'default', theme: 'system' };
}

/** The learner's appearance choices are independent of visits and course content. */
export function useReadingSettings(initialMode?: 'dark' | 'light') {
  const dispatch = useDispatch();
  const [preference, choose] = useState<Preference>(() =>
    initialMode ? { size: 'default', theme: initialMode } : storedPreference(),
  );
  const deviceDark = useMediaQuery('(prefers-color-scheme: dark)', {
    noSsr: true,
  });
  const mode = resolveMode(preference.theme, deviceDark);
  useLayoutEffect(() => {
    dispatch(setTheme(mode));
  }, [dispatch, mode]);
  const save = (change: Partial<Preference>) => {
    const next = { ...preference, ...change };
    choose(next);
    if (initialMode) return;
    try {
      localStorage.setItem(settingsKey, JSON.stringify(next));
    } catch {
      // Apply the choice for this visit if the browser cannot save it.
    }
  };
  return { preference, mode, save };
}

function ReadingMark() {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        color: 'var(--rc-heading)',
        fontFamily: 'var(--rc-heading-font)',
        fontSize: controlSizes.headerIcon,
        fontWeight: 'var(--rc-heading-weight)',
        letterSpacing: learnerLayout.readingMarkTracking,
      }}
    >
      Aa
    </Box>
  );
}

export function ReadingSettings({
  preference,
  mode,
  save,
}: ReturnType<typeof useReadingSettings>) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const dark = mode === 'dark';
  const phone = useMediaQuery(learnerLayout.phoneWindow);
  return (
    <>
      <ToolButton
        variant="header"
        label="Reading settings"
        Icon={ReadingMark}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      />
      {!phone && (
        <ToolButton
          variant="header"
          label={dark ? 'Light theme' : 'Dark theme'}
          Icon={dark ? Sun : Moon}
          onClick={() => save({ theme: dark ? 'light' : 'dark' })}
        />
      )}
      <ModalDialog
        inset
        compact
        buttons={[]}
        title="Reading settings"
        onDismiss={close}
        dialogProps={{ open, onClose: close, 'aria-label': 'Reading settings' }}
      >
        <Stack spacing={2.5} sx={{ pb: 3 }}>
          <Stack gap={1}>
            <Typography variant="subtitle2">Text size</Typography>
            <ToggleButtonGroup
              exclusive
              fullWidth
              aria-label="Text size"
              value={preference.size}
              onChange={(_, size: Size | null) => {
                if (size) save({ size });
              }}
            >
              {Object.entries(sizes).map(([value, label]) => (
                <ToggleButton key={value} value={value}>
                  {label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Stack>
          <Stack gap={1}>
            <Typography variant="subtitle2">Appearance</Typography>
            <ToggleButtonGroup
              exclusive
              fullWidth
              aria-label="Appearance"
              value={preference.theme}
              onChange={(_, theme: ProductPreference | null) => {
                if (theme) save({ theme });
              }}
            >
              {Object.entries(themes).map(([value, label]) => (
                <ToggleButton key={value} value={value}>
                  {label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Stack>
        </Stack>
      </ModalDialog>
    </>
  );
}
