import type { ButtonHTMLAttributes } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import Guacamole from 'guacamole-common-js';
import ConsolePopup from '../components/scenario/console/ConsolePopup';
import ConsoleList from '../components/scenario/console/ConsoleList';
import { lightTheme } from '../../../../../packages/ui/src/lib/styles/muiTheme';
import { darkTheme } from '../../../../../packages/ui/src/lib/styles/muiThemeDark';
import FixtureConsoles from './FixtureConsoles';

jest.mock('react-redux', () => ({ useSelector: jest.fn() }));
jest.mock('@rapid-cmi5/keycloak', () => ({}));
jest.mock('@rapid-cmi5/ui', () => ({
  useToaster: jest.fn(),
  ButtonMinorUi: ({
    children,
    onClick,
    disabled,
  }: ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
jest.mock('@rangeos-nx/frontend/clients/devops-api', () => ({
  DeployedRangeConsoleStatusEnum: { Ready: 'Ready' },
}));
jest.mock('guacamole-common-js', () => ({
  OnScreenKeyboard: jest.fn(() => ({ resize: jest.fn() })),
  WebSocketTunnel: jest.fn(),
  Keyboard: jest.fn(),
  Mouse: jest.fn(),
  Client: jest.fn(),
}));
jest.mock('react-resizable/css/styles.css', () => ({}));
jest.mock('../components/scenario/console/ConsolePopup.css', () => ({}));
jest.mock(
  '../components/scenario/console/virtual-keyboard/osk.css',
  () => ({}),
);

it.each([lightTheme, darkTheme])(
  'opens, maximizes and reopens an offline console in $palette.mode mode',
  async (theme) => {
    jest.useFakeTimers();
    render(
      <ThemeProvider theme={theme}>
        <FixtureConsoles>
          <ConsoleList
            consoles={[
              {
                name: 'Analyst desktop',
                protocol: 'rdp',
                status: 'Ready',
                url: 'offline://fixture/desktop',
                details: { connectionId: 'desktop', connectionType: 'c' },
              },
            ]}
          />
        </FixtureConsoles>
      </ThemeProvider>,
    );
    const launch = screen.getByRole('button', { name: 'rdp' });
    for (let i = 0; i < 2; i++) {
      fireEvent.click(launch);
      const popup = await screen.findByTestId('scenario-console-popup');
      const titleBar = screen.getByRole('banner');
      const colors = document.createElement('div').style;
      colors.backgroundColor = theme.palette.grey[900];
      colors.color = theme.palette.common.white;
      expect(getComputedStyle(titleBar).backgroundColor).toBe(
        colors.backgroundColor,
      );
      expect(getComputedStyle(titleBar).color).toBe(colors.color);
      const frame = popup.querySelector('[data-console-frame]')!;
      expect(getComputedStyle(frame).backgroundColor).toBe('rgb(0, 0, 0)');
      const keyboard = screen.getByRole('button', { name: 'Keyboard' });
      expect(keyboard.hasAttribute('disabled')).toBe(true);
      fireEvent.mouseOver(keyboard.parentElement!);
      act(() => jest.advanceTimersByTime(550));
      const tooltip = screen.getByRole('tooltip');
      expect(tooltip.textContent).toBe('Keyboard');
      expect(Number(getComputedStyle(tooltip).zIndex)).toBeGreaterThan(
        Number(popup.style.zIndex),
      );
      fireEvent.mouseLeave(keyboard.parentElement!);
      expect(popup.getAttribute('data-connected')).toBe('false');
      expect(
        popup.querySelector('[data-connection-state="loading"]'),
      ).toBeTruthy();
      expect(
        popup.querySelector('.console-loading-layer')?.childElementCount,
      ).toBe(0);
      expect(popup.querySelector('.console-display-area')?.textContent).toBe(
        '',
      );
      act(() => jest.advanceTimersByTime(1500));
      expect(
        popup.querySelector('[data-connection-state="connected"]'),
      ).toBeTruthy();
      expect(
        popup
          .querySelector('.console-loading-layer')
          ?.getAttribute('aria-hidden'),
      ).toBe('true');
      expect(popup.getAttribute('data-connected')).toBe('false');
      fireEvent.click(
        screen.getByRole('button', { name: 'Fullscreen Toggle' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByTestId('scenario-console-popup')).toBeNull();
    }
    jest.useRealTimers();
    expect(Guacamole.WebSocketTunnel).not.toHaveBeenCalled();
    expect(Guacamole.Client).not.toHaveBeenCalled();
  },
);

it('keeps the loading indicator until a connected Guacamole display has dimensions', () => {
  jest.mocked(document.getElementById).mockRestore();
  const element = document.createElement('div');
  const display = {
    getElement: () => element,
    getWidth: () => 0,
    getHeight: () => 0,
    scale: jest.fn(),
    showCursor: jest.fn(),
    onresize: (_width: number, _height: number) => {},
  };
  const client = {
    getDisplay: () => display,
    connect: jest.fn(),
    disconnect: jest.fn(),
    onstatechange: (_state: number) => {},
  };
  (Guacamole.Client as jest.Mock).mockImplementationOnce(() => client);
  render(
    <ThemeProvider theme={lightTheme}>
      <FixtureConsoles>
        <ConsolePopup
          connectionId="live"
          connectionType="c"
          connectionUrl="https://example.test"
          token="fixture"
          setCurrentZIndex={jest.fn()}
        />
      </FixtureConsoles>
    </ThemeProvider>,
  );
  expect(client.connect).toHaveBeenCalled();
  act(() => client.onstatechange(3));
  const layer = screen.getByText('Connecting to console…').parentElement;
  expect(layer?.getAttribute('aria-hidden')).toBe('false');
  act(() => display.onresize(800, 600));
  expect(layer?.getAttribute('aria-hidden')).toBe('true');
});
