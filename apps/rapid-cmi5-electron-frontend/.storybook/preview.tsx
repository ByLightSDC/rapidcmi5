import '../../../assets/brand/fonts/fonts.css';
import '../src/styles.css';
import CssBaseline from '@mui/material/CssBaseline';
import type { Decorator, Preview } from '@storybook/react-webpack5';
import { ProductPreference, ProductThemeProvider } from '@rapid-cmi5/ui';

const preferences: ProductPreference[] = ['system', 'light', 'dark'];

/**
 * Reads the mode chosen in the toolbar or in the URL. A value the product
 * theme does not know falls back to the device preference.
 */
function preferenceOf(value: unknown): ProductPreference {
  return preferences.find((preference) => preference === value) ?? 'system';
}

const withProductTheme: Decorator = (Story, context) => (
  <ProductThemeProvider
    preference={preferenceOf(context.globals['productMode'])}
  >
    <CssBaseline>
      <Story />
    </CssBaseline>
  </ProductThemeProvider>
);

const preview: Preview = {
  decorators: [withProductTheme],
  globalTypes: {
    productMode: {
      description: 'Colour mode of the product theme',
      toolbar: {
        title: 'Mode',
        icon: 'mirror',
        items: [
          { value: 'system', title: 'System' },
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { productMode: 'system' },
};

export default preview;
