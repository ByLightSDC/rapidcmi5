import { useId } from 'react';
import { Circle, CircleCheck } from 'lucide-react';
import Box from '@mui/material/Box';
import FormControl from '@mui/material/FormControl';
import FormLabel from '@mui/material/FormLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Typography from '@mui/material/Typography';
import {
  controlSizes,
  cssVariables,
  settingsLayout,
  productTokens,
  type ProductMode,
  type ProductPreference,
} from '@rapid-cmi5/ui';

const choices: {
  preference: ProductPreference;
  label: string;
  modes: ProductMode[];
}[] = [
  { preference: 'system', label: 'Follow device', modes: ['light', 'dark'] },
  { preference: 'light', label: 'Light', modes: ['light'] },
  { preference: 'dark', label: 'Dark', modes: ['dark'] },
];

const isPreference = (value: string): value is ProductPreference =>
  choices.some(({ preference }) => preference === value);

/** A line of the picture, which stands for text or a button. */
function Line({ width, color }: { width: string; color: string }) {
  return (
    <Box
      sx={{
        width,
        height: 'calc(var(--rc-gap) / 2)',
        borderRadius: 'var(--rc-control-radius)',
        backgroundColor: `var(${color})`,
      }}
    />
  );
}

/** A small picture of the app in one mode, painted with the roles of that mode. */
function ModePicture({ mode, split }: { mode: ProductMode; split: boolean }) {
  return (
    <Box
      sx={{
        ...cssVariables(productTokens, mode),
        position: 'absolute',
        inset: 0,
        clipPath: split
          ? mode === 'light'
            ? 'inset(0 50% 0 0)'
            : 'inset(0 0 0 50%)'
          : undefined,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--rc-canvas)',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          padding: 'var(--rc-gap)',
          backgroundColor: 'var(--rc-canvas)',
          borderBlockEnd: '1px solid var(--rc-seam)',
        }}
      >
        <Line width="30%" color="--rc-muted" />
        <Line width="20%" color="--rc-action" />
      </Box>
      <Box sx={{ flex: 1, display: 'flex' }}>
        <Box
          sx={{
            width: '30%',
            display: 'grid',
            alignContent: 'start',
            gap: 'calc(var(--rc-gap) / 2)',
            padding: 'var(--rc-gap)',
            backgroundColor: 'var(--rc-outline)',
          }}
        >
          <Line width="100%" color="--rc-selected" />
          <Line width="85%" color="--rc-divider" />
          <Line width="65%" color="--rc-divider" />
        </Box>
        <Box
          sx={{
            flex: 1,
            display: 'grid',
            alignContent: 'start',
            gap: 'calc(var(--rc-gap) / 2)',
            padding: 'var(--rc-gap)',
          }}
        >
          <Line width="70%" color="--rc-heading" />
          <Line width="100%" color="--rc-divider" />
          <Line width="85%" color="--rc-divider" />
        </Box>
      </Box>
    </Box>
  );
}

/** Follow device, Light or Dark. The whole app shows a choice as soon as it is made. */
export function AppearancePane({
  preference,
  onPreview,
}: {
  preference: ProductPreference;
  onPreview: (next: ProductPreference) => void;
}) {
  const labelId = useId();
  const light = productTokens.accent.light.tint;
  const dark = productTokens.accent.dark.selected;
  return (
    <FormControl fullWidth>
      <FormLabel
        id={labelId}
        component="div"
        sx={{
          marginBlockEnd: settingsLayout.labelGap,
          lineHeight: 1.4,
          color: 'var(--rc-heading)',
          fontFamily: 'var(--rc-heading-font)',
          fontWeight: 620,
          '&.Mui-focused': { color: 'var(--rc-heading)' },
        }}
      >
        Theme
      </FormLabel>
      <RadioGroup
        name="settings-theme"
        aria-labelledby={labelId}
        value={preference}
        onChange={(_event, value) => {
          if (isPreference(value)) onPreview(value);
        }}
        sx={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: settingsLayout.cardGap,
        }}
      >
        {choices.map((choice) => {
          const chosen = choice.preference === preference;
          return (
            <Box
              key={choice.preference}
              component="label"
              sx={{
                overflow: 'hidden',
                cursor: 'pointer',
                borderRadius: 'var(--rc-panel-radius)',
                border: '1px solid',
                borderColor: chosen ? 'primary.main' : 'divider',
                backgroundColor: chosen ? 'var(--rc-tint)' : 'transparent',
                boxShadow: chosen ? settingsLayout.themeSelection : undefined,
              }}
            >
              <Box
                aria-hidden="true"
                sx={{
                  ...settingsLayout.themePicture,
                  background:
                    choice.preference === 'system'
                      ? `linear-gradient(to right, ${light} 50%, ${dark} 50%)`
                      : choice.preference === 'light'
                        ? light
                        : dark,
                }}
              >
                <Box sx={settingsLayout.themeFrame}>
                  {choice.modes.map((mode) => (
                    <ModePicture
                      key={mode}
                      mode={mode}
                      split={choice.modes.length > 1}
                    />
                  ))}
                </Box>
              </Box>
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  flexDirection: { xs: 'column-reverse', sm: 'row-reverse' },
                  gap: { xs: 0, sm: 'var(--rc-gap)' },
                  ...settingsLayout.labelRow,
                }}
              >
                <Radio
                  value={choice.preference}
                  slotProps={{ input: { 'aria-label': choice.label } }}
                  icon={<Circle size={controlSizes.smallIcon} />}
                  checkedIcon={
                    <CircleCheck
                      size={controlSizes.headerIcon}
                      fill="var(--rc-link)"
                      color="var(--rc-panel)"
                    />
                  }
                  disableRipple
                  disableFocusRipple
                />
                <Typography component="span" variant="body2" align="center">
                  {choice.label}
                </Typography>
              </Box>
            </Box>
          );
        })}
      </RadioGroup>
    </FormControl>
  );
}
