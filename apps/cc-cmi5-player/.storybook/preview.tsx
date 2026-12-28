import '../../../assets/brand/fonts/fonts.css';
import '../src/styles.css';
import '../src/app/components/player/rc5-styles.css';
import CssBaseline from '@mui/material/CssBaseline';
import GlobalStyles from '@mui/material/GlobalStyles';
import type { Decorator, Preview } from '@storybook/react-webpack5';
import {
  CoursePresentationProvider,
  cssVariables,
  productTokens,
} from '@rapid-cmi5/ui';

/** Gives a story the course theme and the root variables that the player sets. */
const withPlayerTheme: Decorator = (Story, context) => {
  const mode = context.globals['playerMode'] === 'dark' ? 'dark' : 'light';
  return (
    <CoursePresentationProvider themeMode={mode}>
      <GlobalStyles styles={{ ':root': cssVariables(productTokens, mode) }} />
      <CssBaseline />
      <Story />
    </CoursePresentationProvider>
  );
};

const preview: Preview = {
  decorators: [withPlayerTheme],
  parameters: { layout: 'fullscreen' },
  globalTypes: {
    playerMode: {
      description: 'Colour mode of the player',
      toolbar: {
        title: 'Mode',
        icon: 'mirror',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { playerMode: 'light' },
};

export default preview;
