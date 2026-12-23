import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ReactNode } from 'react';
import { useRapidCmi5Opts } from '../state/session/RapidCmi5OptsContext';
import { useHostOptions } from './HostOptionsContext';
import type { HostOptions } from './hostOptions';
import { RapidCmi5 } from './main';

// The session, the store and the screens need a project on disk. This spec is
// about what reaches them, so a probe stands in for the screen.
function mockPassThrough({ children }: { children: ReactNode }) {
  return children;
}
jest.mock('react-redux', () => ({ Provider: mockPassThrough }));
jest.mock('redux-persist/integration/react', () => ({
  PersistGate: mockPassThrough,
}));
jest.mock('../state/store/store', () => ({}));
jest.mock('../state/session/GitContext', () => ({
  GitContextProvider: mockPassThrough,
}));
jest.mock('../state/course/RC5Context', () => ({
  RC5ContextProvider: mockPassThrough,
}));
jest.mock('./ElectronEventBridge', () => ({
  ElectronEventsBridge: () => null,
}));
jest.mock('./RC5Modals', () => () => null);
jest.mock('./Landing', () => () => <MockProbe />);

let seen: Partial<HostOptions>;
function MockProbe() {
  const { userAuth, aiThinking } = useRapidCmi5Opts();
  seen = useHostOptions();
  return (
    <p>
      {userAuth?.userName}, {String(aiThinking)}
    </p>
  );
}

const userAuth = { userName: 'Ada', userEmail: 'ada@example.com' };

it('gives the editor the options of the host beside the ones it had', () => {
  const chrome = { headerVisible: false, breadcrumbsVisible: false };
  const onEditorActionsChange = jest.fn();
  render(
    <RapidCmi5
      userAuth={userAuth}
      aiThinking
      developerTools={false}
      chrome={chrome}
      onEditorActionsChange={onEditorActionsChange}
    />,
  );
  expect(screen.getByText('Ada, true')).toBeInTheDocument();
  expect(seen.developerTools).toBe(false);
  expect(seen.chrome).toBe(chrome);
  expect(seen.onEditorActionsChange).toBe(onEditorActionsChange);
});

it('works for a host that passes none of the new options', () => {
  render(<RapidCmi5 userAuth={userAuth} />);
  expect(screen.getByText('Ada, undefined')).toBeInTheDocument();
  expect(seen.developerTools).toBeUndefined();
  expect(seen.onEditorActionsChange).toBeUndefined();
});
