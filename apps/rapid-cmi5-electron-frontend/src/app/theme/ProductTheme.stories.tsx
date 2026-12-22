import '../../../../../assets/brand/fonts/fonts.css';
import { ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import SaveIcon from '@mui/icons-material/Save';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
  cssVariables,
  ProductMode,
  ProductThemeProvider,
  productTokens,
  TextFieldMainUi,
} from '@rapid-cmi5/ui';

const modes: ProductMode[] = ['light', 'dark'];

/** Shows the same content once in each mode, side by side. */
function BothModes({
  children,
}: {
  children: (mode: ProductMode) => ReactNode;
}) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
      {modes.map((mode) => (
        <ProductThemeProvider key={mode} preference={mode}>
          <Box
            component="section"
            aria-label={`${mode} mode`}
            sx={{
              bgcolor: 'background.default',
              color: 'text.primary',
              p: 'var(--rc-page-pad)',
              minHeight: '100vh',
            }}
          >
            <Typography variant="h2" sx={{ mb: 'var(--rc-row)' }}>
              {mode === 'light' ? 'Light' : 'Dark'}
            </Typography>
            {children(mode)}
          </Box>
        </ProductThemeProvider>
      ))}
    </Box>
  );
}

function Swatches({ mode }: { mode: ProductMode }) {
  const colourRoles = Object.entries(cssVariables(productTokens, mode)).filter(
    ([, value]) => value.startsWith('#'),
  );
  return (
    <Stack
      component="ul"
      sx={{ listStyle: 'none', p: 0, m: 0, gap: 'var(--rc-gap)' }}
    >
      {colourRoles.map(([name, value]) => (
        <Stack
          component="li"
          key={name}
          direction="row"
          sx={{ alignItems: 'center', gap: 'var(--rc-row)' }}
        >
          <Box
            sx={{
              width: 'var(--rc-control-height)',
              height: 'var(--rc-control-height)',
              borderRadius: 'var(--rc-control-radius)',
              border: '1px solid var(--rc-divider)',
              backgroundColor: `var(${name})`,
            }}
          />
          <Typography component="code" sx={{ fontFamily: 'monospace' }}>
            {name} {value}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

function Components() {
  return (
    <Stack sx={{ gap: 'var(--rc-panel-pad)', alignItems: 'flex-start' }}>
      <Typography variant="h3">Course title</Typography>
      <Typography>
        Body text on the writing surface with a <Link href="#">link</Link>.
      </Typography>
      <Stack direction="row" sx={{ gap: 'var(--rc-gap)', flexWrap: 'wrap' }}>
        <Button variant="contained">Save</Button>
        <Button variant="outlined">Preview</Button>
        <Button variant="text">Cancel</Button>
        <Button variant="contained" disabled>
          Publish
        </Button>
        <IconButton aria-label="Save">
          <SaveIcon />
        </IconButton>
      </Stack>
      <TextField label="Lesson name" defaultValue="Getting started" />
      {/* Missing information takes the warning role, and error stays for a failed action. */}
      <TextField
        label="Course name"
        required
        color="warning"
        helperText="Enter a course name."
        sx={{
          '& .MuiInputLabel-root, & .MuiFormHelperText-root': {
            color: 'warning.main',
          },
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: 'warning.main',
          },
        }}
      />
      <Stack sx={{ gap: 'var(--rc-gap)', width: '100%' }}>
        <Alert severity="success">The course was saved.</Alert>
        <Alert severity="warning">The lesson has no slides yet.</Alert>
        <Alert severity="error">The course could not be exported.</Alert>
      </Stack>
      <Typography variant="h4">
        Shared components before their migration
      </Typography>
      <Stack direction="row" sx={{ gap: 'var(--rc-gap)' }}>
        <ButtonModalMainUi>Apply</ButtonModalMainUi>
        <ButtonModalCancelUi>Cancel</ButtonModalCancelUi>
      </Stack>
      <TextFieldMainUi label="Shared text field" defaultValue="Slide one" />
    </Stack>
  );
}

export default {
  title: 'Theme/Product theme',
  parameters: { layout: 'fullscreen' },
};

export const Tokens = {
  render: () => <BothModes>{(mode) => <Swatches mode={mode} />}</BothModes>,
};

export const ComponentsInBothModes = {
  name: 'Components',
  render: () => <BothModes>{() => <Components />}</BothModes>,
};

export const FollowsTheDevice = {
  name: 'Follows the device',
  render: () => (
    <ProductThemeProvider>
      <Box
        sx={{
          bgcolor: 'background.default',
          color: 'text.primary',
          p: 'var(--rc-page-pad)',
          minHeight: '100vh',
        }}
      >
        <Typography variant="h2">System preference</Typography>
        <Typography sx={{ mb: 'var(--rc-row)' }}>
          This story follows the colour scheme of the device.
        </Typography>
        <Components />
      </Box>
    </ProductThemeProvider>
  ),
};
