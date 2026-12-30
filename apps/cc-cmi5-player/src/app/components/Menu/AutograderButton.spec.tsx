import { fireEvent, render, screen, within } from '@testing-library/react';
import { AuManagerContext } from '../../session/AuManager';
import AutograderButton from './AutograderButton';

jest.mock('../../session/AuManager', () => ({
  AuManagerContext: jest.requireActual('react').createContext({}),
}));
jest.mock('@rapid-cmi5/ui', () => {
  const lib = '../../../../../../packages/ui/src/lib';
  return {
    config: { CMI5_SSO_ENABLED: false },
    ...jest.requireActual(`${lib}/layout/PanelTitle`),
    ...jest.requireActual(`${lib}/inputs/buttons/ToolButton`),
    ...jest.requireActual(`${lib}/styles/theme/learner`),
  };
});
jest.mock('react-redux', () => ({ useSelector: () => null }));
jest.mock('../../redux/auReducer', () => ({}));
jest.mock('../team-consoles/TeamGraderPanel', () => ({ default: () => null }));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  getScenarioDirectives: () => [{ uuid: 'lab', name: 'Network lab' }],
}));
jest.mock('../scenario/IndividualGraders', () => ({
  useIndividualGraders: () => ({
    agsLoaded: true,
    agsError: null,
    finishedTaskUUIDs: new Set(['route']),
    labProgress: 50,
    autoGraders: [
      { uuid: 'route', name: 'Set the route' },
      { uuid: 'verify', name: 'Verify connectivity' },
    ],
  }),
}));

function lesson(activeTab: number, slides: { content: string }[]) {
  return (
    <AuManagerContext.Provider
      value={
        { activeTab, slides } as React.ContextType<typeof AuManagerContext>
      }
    >
      <AutograderButton onSelect={() => undefined} />
      <main>{slides[activeTab].content}</main>
    </AuManagerContext.Provider>
  );
}

it('opens from a different slide, preserves the current slide and remains available after navigation', () => {
  const slides = [
    { content: 'Read the instructions' },
    { content: ':::scenario' },
    { content: 'Review' },
  ];
  const view = render(lesson(0, slides));
  fireEvent.click(screen.getByRole('button', { name: 'Autograders' }));
  const panel = screen.getByRole('dialog');
  expect(within(panel).getByText('1 of 2 complete')).toBeTruthy();
  expect(within(panel).getAllByRole('listitem')).toHaveLength(2);
  fireEvent.click(
    within(panel).getByRole('button', { name: 'Close autograders' }),
  );
  expect(screen.getByText('Read the instructions')).toBeTruthy();
  view.rerender(lesson(2, slides));
  fireEvent.click(screen.getByRole('button', { name: 'Autograders' }));
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByText('Review')).toBeTruthy();
});

it('omits the grader control for a lesson without scenario activities', () => {
  render(lesson(0, [{ content: 'Read the instructions' }]));
  expect(screen.queryByRole('button', { name: 'Autograders' })).toBeNull();
});

it('links to a repeated lab only from slides without that lab', () => {
  const slides = [
    { content: ':::scenario' },
    { content: 'Read the instructions' },
    { content: ':::scenario' },
  ];
  const view = render(lesson(0, slides));
  fireEvent.click(screen.getByRole('button', { name: 'Autograders' }));
  const link = () => screen.queryByRole('button', { name: /Go to slide/ });
  expect(link()).toBeNull();
  view.rerender(lesson(2, slides));
  expect(link()).toBeNull();
  view.rerender(lesson(1, slides));
  expect(link()?.getAttribute('aria-label')).toBe('Go to slide 1');
  expect(screen.getAllByText('Network lab')).toHaveLength(1);
});
