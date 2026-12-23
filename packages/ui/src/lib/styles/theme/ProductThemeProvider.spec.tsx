import '@testing-library/jest-dom/extend-expect';
import { act, render, screen } from '@testing-library/react';
import Button from '@mui/material/Button';
import { createTheme, useTheme } from '@mui/material';
import {
  createProductTheme,
  ProductThemeProvider,
} from './ProductThemeProvider';
import { ProductMode, productTokens } from './tokens';

const darkQuery = '(prefers-color-scheme: dark)';

/**
 * Stands in for the browser colour scheme, which jsdom does not implement,
 * following the matchMedia replacement that the Jest documentation describes.
 */
function installDevice(dark: boolean) {
  let deviceDark = dark;
  const listeners = new Set<(event: { matches: boolean }) => void>();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return query === darkQuery && deviceDark;
      },
      media: query,
      onchange: null,
      addListener: (listener: (event: { matches: boolean }) => void) =>
        listeners.add(listener),
      removeListener: (listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener),
      addEventListener: (
        _type: string,
        listener: (event: { matches: boolean }) => void,
      ) => listeners.add(listener),
      removeEventListener: (
        _type: string,
        listener: (event: { matches: boolean }) => void,
      ) => listeners.delete(listener),
      dispatchEvent: () => false,
    }),
  });
  return {
    listenerCount: () => listeners.size,
    setDark(next: boolean) {
      deviceDark = next;
      act(() => {
        listeners.forEach((listener) => listener({ matches: next }));
      });
    },
  };
}

function ModeProbe() {
  const theme = useTheme();
  return <span>mode {theme.palette.mode}</span>;
}

function scopeOf(container: HTMLElement) {
  const scope = container.firstElementChild;
  if (!(scope instanceof HTMLElement)) {
    throw new Error('The product theme rendered no scope element.');
  }
  return scope;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('createProductTheme', () => {
  it.each<ProductMode>(['light', 'dark'])(
    'derives every primary shade from the token in %s mode',
    (mode) => {
      const main = productTokens.accent[mode].interactive;
      const { primary } = createProductTheme(mode).palette;
      const fromToken = createTheme({ palette: { mode, primary: { main } } })
        .palette.primary;

      expect(primary.main).toBe(main);
      expect(primary.dark).toBe(fromToken.dark);
      expect(primary.light).toBe(fromToken.light);
    },
  );
});

describe('ProductThemeProvider', () => {
  it.each<ProductMode>(['light', 'dark'])(
    'carries one changed token into the CSS variable and the MUI theme in %s mode',
    (mode) => {
      installDevice(false);
      const tokens = structuredClone(productTokens);
      tokens.accent[mode].fill = '#4534A1';

      const { container } = render(
        <>
          <ProductThemeProvider preference={mode}>
            <Button variant="contained">Shipped action</Button>
          </ProductThemeProvider>
          <ProductThemeProvider preference={mode} tokens={tokens}>
            <Button variant="contained">Changed action</Button>
          </ProductThemeProvider>
        </>,
      );
      const [shipped, changed] = Array.from(container.children).map((el) => {
        if (!(el instanceof HTMLElement)) throw new Error('Missing scope.');
        return el;
      });

      expect(shipped.style.getPropertyValue('--rc-action')).toBe(
        productTokens.accent[mode].fill,
      );
      expect(
        screen.getByRole('button', { name: 'Shipped action' }),
      ).toHaveStyle({
        backgroundColor: productTokens.accent[mode].fill,
      });
      expect(changed.style.getPropertyValue('--rc-action')).toBe('#4534A1');
      expect(
        screen.getByRole('button', { name: 'Changed action' }),
      ).toHaveStyle({
        backgroundColor: '#4534A1',
      });
    },
  );

  it('follows the device while the preference is system', () => {
    const device = installDevice(true);
    const { container } = render(
      <ProductThemeProvider>
        <ModeProbe />
      </ProductThemeProvider>,
    );

    expect(screen.getByText('mode dark')).toBeInTheDocument();
    expect(scopeOf(container).style.getPropertyValue('--rc-canvas')).toBe(
      productTokens.surface.dark.canvas,
    );

    device.setDark(false);

    expect(screen.getByText('mode light')).toBeInTheDocument();
    expect(scopeOf(container).style.getPropertyValue('--rc-canvas')).toBe(
      productTokens.surface.light.canvas,
    );
  });

  it.each<[ProductMode, boolean]>([
    ['light', true],
    ['dark', false],
  ])(
    'keeps the explicit %s preference whatever the device shows',
    (preference, deviceDark) => {
      const device = installDevice(deviceDark);
      const { container } = render(
        <ProductThemeProvider preference={preference}>
          <ModeProbe />
        </ProductThemeProvider>,
      );

      expect(screen.getByText(`mode ${preference}`)).toBeInTheDocument();
      device.setDark(!deviceDark);
      expect(screen.getByText(`mode ${preference}`)).toBeInTheDocument();
      expect(scopeOf(container).style.getPropertyValue('--rc-canvas')).toBe(
        productTokens.surface[preference].canvas,
      );
    },
  );

  it('listens to the device only while the preference is system', () => {
    const device = installDevice(false);
    const { rerender, unmount } = render(
      <ProductThemeProvider preference="system">
        <ModeProbe />
      </ProductThemeProvider>,
    );
    expect(device.listenerCount()).toBe(1);

    for (const preference of ['light', 'dark'] as const) {
      rerender(
        <ProductThemeProvider preference={preference}>
          <ModeProbe />
        </ProductThemeProvider>,
      );
      expect(device.listenerCount()).toBe(0);
    }

    rerender(
      <ProductThemeProvider preference="system">
        <ModeProbe />
      </ProductThemeProvider>,
    );
    expect(device.listenerCount()).toBe(1);
    device.setDark(true);
    expect(screen.getByText('mode dark')).toBeInTheDocument();

    unmount();
    expect(device.listenerCount()).toBe(0);
  });
});
