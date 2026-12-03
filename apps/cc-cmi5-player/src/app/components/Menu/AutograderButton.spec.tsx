import { useCallback, useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { AuManagerContext } from '../../session/AuManager';
import AutograderButton from './AutograderButton';

jest.mock('../../session/AuManager', () => ({
  AuManagerContext: jest.requireActual('react').createContext({}),
}));
jest.mock('@rapid-cmi5/ui', () => ({ config: { CMI5_SSO_ENABLED: false } }));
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
    failedTaskUUIDs: new Set(['verify']),
    finishedTaskUUIDs: new Set(['route']),
    labProgress: 50,
    autoGraders: [
      { uuid: 'route', name: 'Set the route' },
      { uuid: 'verify', name: 'Verify connectivity' },
    ],
  }),
}));

function Lesson({
  activeTab,
  slides,
}: {
  activeTab: number;
  slides: { content: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const onBack = useCallback(() => setOpen(false), []);
  return (
    <AuManagerContext.Provider
      value={
        { activeTab, slides } as React.ContextType<typeof AuManagerContext>
      }
    >
      <nav aria-label="Slides" hidden={open} />
      <div ref={setHost} hidden={!open} />
      <AutograderButton
        open={open}
        panelHost={host}
        onOpen={() => setOpen(true)}
        onBack={onBack}
      />
      <main>{slides[activeTab].content}</main>
    </AuManagerContext.Provider>
  );
}

it('opens from a different slide, preserves the current slide and remains available after navigation', async () => {
  const slides = [
    { content: 'Read the instructions' },
    { content: ':::scenario' },
    { content: 'Review' },
  ];
  const view = render(<Lesson activeTab={0} slides={slides} />);
  fireEvent.click(screen.getByRole('button', { name: 'Autograders' }));
  const panel = screen.getByRole('region');
  expect(screen.getByRole('main')).toBeTruthy();
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(document.activeElement?.textContent).toBe('Back to navigation');
  expect(within(panel).getByText('Failed')).toBeTruthy();
  expect(within(panel).getByText('1 of 2 complete')).toBeTruthy();
  expect(within(panel).getAllByRole('listitem')).toHaveLength(2);
  fireEvent.click(
    within(panel).getByRole('button', { name: 'Back to navigation' }),
  );
  expect(screen.getByRole('navigation', { name: 'Slides' })).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Autograders' }),
  );
  expect(screen.getByText('Read the instructions')).toBeTruthy();
  view.rerender(<Lesson activeTab={2} slides={slides} />);
  fireEvent.click(screen.getByRole('button', { name: 'Autograders' }));
  expect(screen.getByRole('region')).toBeTruthy();
  await act(async () => {});
  expect(screen.getByText('Review')).toBeTruthy();
});

it('omits the grader control for a lesson without scenario activities', () => {
  render(
    <Lesson activeTab={0} slides={[{ content: 'Read the instructions' }]} />,
  );
  expect(screen.queryByRole('button', { name: 'Autograders' })).toBeNull();
});
