import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import { Switch, Tooltip, useTheme } from '@mui/material';
import { setTheme, themeColor } from '@rapid-cmi5/ui';
import { useDispatch, useSelector } from 'react-redux';
import { TOOLTIP_ENTER_DELAY, TOOLTIP_ENTER_NEXT_DELAY } from './shared';

/** Changes between the light and the dark colours of the player. */
export default function ThemeSwitch() {
  const dispatch = useDispatch();
  const isDark = useSelector(themeColor) === 'dark';
  const { button } = useTheme();
  const label = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
  const icon = {
    fontSize: 'small',
    sx: { backgroundColor: 'background.default', borderRadius: '12px' },
    style: { fill: button.iconColor },
  } as const;

  return (
    <Tooltip
      title={label}
      enterDelay={TOOLTIP_ENTER_DELAY}
      enterNextDelay={TOOLTIP_ENTER_NEXT_DELAY}
    >
      <Switch
        checked={isDark}
        slotProps={{ input: { 'aria-label': label, role: 'switch' } }}
        icon={<LightModeIcon {...icon} />}
        checkedIcon={<DarkModeIcon {...icon} />}
        onChange={(event) =>
          dispatch(setTheme(event.target.checked ? 'dark' : 'light'))
        }
      />
    </Tooltip>
  );
}
