import { ReactNode } from 'react';
import { ConsoleProvider } from '../components/scenario/console/ConsoleContext';
import ConsolesDisplay from '../components/scenario/console/ConsolesDisplay';
import { scenarioFixture } from './scenarioFixture.config';

export default function FixtureConsoles({ children }: { children: ReactNode }) {
  return (
    <ConsoleProvider previewOnly scenarioId={scenarioFixture.scenarioId}>
      <ConsolesDisplay>
        <>{children}</>
      </ConsolesDisplay>
    </ConsoleProvider>
  );
}
