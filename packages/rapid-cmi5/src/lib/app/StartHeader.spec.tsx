import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { ProductThemeProvider } from '@rapid-cmi5/ui';
import { StartHeader } from './StartHeader';
import { useFixtureHost } from './test/hostFixture';
import type { HostOptions } from './hostOptions';

type FixtureOptions = Parameters<typeof useFixtureHost>[0];

function Subject({
  options,
  change,
}: {
  options: FixtureOptions;
  change?: Partial<HostOptions>;
}) {
  return <StartHeader {...useFixtureHost(options)} {...change} />;
}

const names = () =>
  screen
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label'));

it.each([
  [
    'the desktop',
    { desktop: true, developerTools: true },
    ['Terminal', 'AI Tools', 'Use dark theme', 'Settings'],
  ],
  [
    'the desktop where the host does not choose',
    { desktop: true },
    ['Terminal', 'AI Tools', 'Use dark theme', 'Settings'],
  ],
  [
    'the desktop without Developer tools',
    { desktop: true, developerTools: false },
    ['AI Tools', 'Use dark theme', 'Settings'],
  ],
  [
    'the web',
    { desktop: false, developerTools: true },
    ['Use dark theme', 'Settings'],
  ],
])('shows the controls of %s', (_name, options, expected) => {
  render(<Subject options={options} />);
  expect(names()).toEqual(expected);
  expect(screen.getByText('RapidCMI5')).toBeInTheDocument();
});

it('hides when the host hides the header', () => {
  const { container } = render(
    <Subject
      options={{ desktop: true, developerTools: true, headerVisible: false }}
    />,
  );
  expect(container).toBeEmptyDOMElement();
});

it('opens Settings, and turns the theme on screen into an explicit choice', async () => {
  const open = jest.fn();
  const setPreference = jest.fn();
  render(
    <ProductThemeProvider preference="dark">
      <Subject
        options={{ desktop: false, developerTools: true }}
        change={{
          settings: { open },
          appearance: {
            preference: 'system',
            resolvedMode: 'dark',
            setPreference,
          },
        }}
      />
    </ProductThemeProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(open).toHaveBeenCalledTimes(1);
  await userEvent.click(
    screen.getByRole('button', { name: 'Use light theme' }),
  );
  expect(setPreference).toHaveBeenCalledWith('light');
});
