import { render } from '@testing-library/react';
import { useSelector } from 'react-redux';
import { rangeDataSel } from '../../redux/auReducer';
import { ScenarioUpdatesContextProvider } from './ScenarioUpdatesContext';
import ScenarioWrapper from './ScenarioWrapper';

jest.mock('react-redux', () => ({ useSelector: jest.fn() }));
jest.mock('../../redux/auReducer', () => ({
  rangeDataSel: jest.fn(),
  rangeConsoleDataSel: jest.fn(),
}));
jest.mock('../../utils/LmsStatementManager', () => ({}));
jest.mock('../../debug', () => ({}));
jest.mock('./constants', () => ({}));
jest.mock('./ScenarioConsoleTab', () => ({}));
jest.mock('./ScenarioUpdatesContext', () => ({
  ScenarioUpdatesContextProvider: jest.fn(() => null),
}));
jest.mock('./console/ConsoleContext', () => ({
  ConsoleProvider: ({ children }: any) => children,
}));
jest.mock('./console/ConsolesDisplay', () => ({
  __esModule: true,
  default: ({ children }: any) => children,
}));
jest.mock('./ScenarioAccessCheck', () => () => null);

it('starts scenario updates before console credentials and follows a replacement deployment', () => {
  let deployedScenarios = ['deployment-A'];
  (useSelector as unknown as jest.Mock).mockImplementation((selector) =>
    selector === rangeDataSel
      ? { rangeId: 'range', deployedScenarios }
      : { credentials: [] },
  );
  const tree = () => (
    <ScenarioWrapper>
      <span />
    </ScenarioWrapper>
  );
  const { rerender } = render(tree());
  const renders = (ScenarioUpdatesContextProvider as jest.Mock).mock.calls;
  expect(renders.at(-1)?.[0]).toMatchObject({
    rangeIdSel: 'range',
    scenarioIdSel: 'deployment-A',
  });
  deployedScenarios = ['deployment-B'];
  rerender(tree());
  expect(renders.at(-1)?.[0]).toMatchObject({
    rangeIdSel: 'range',
    scenarioIdSel: 'deployment-B',
  });
});
