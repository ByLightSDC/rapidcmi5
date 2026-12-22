import '../../../../../assets/brand/fonts/fonts.css';
import { StartHeader } from './StartHeader';
import { useFixtureHost } from './test/hostFixture';

function Story(options: Parameters<typeof useFixtureHost>[0]) {
  return <StartHeader {...useFixtureHost(options)} />;
}

export default {
  title: 'Shell/Start header',
  parameters: { layout: 'fullscreen' },
};

export const Web = {
  render: () => <Story desktop={false} developerTools />,
};

export const Desktop = {
  render: () => <Story desktop developerTools />,
};

export const DesktopWithoutDeveloperTools = {
  render: () => <Story desktop developerTools={false} />,
};
