import '@testing-library/jest-dom';
import {
  StrictMode,
  useContext,
  useState,
  type ComponentProps,
  type ContextType,
} from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { ConsoleContext, ConsoleProvider } from '../console/ConsoleContext';
import type { ConsoleStatus } from '../console/ConsolePopup';
import { ScenarioUpdatesContext } from '../ScenarioUpdatesContext';
import { TeamScenarioContext } from '../../team-consoles/TeamScenarioContext';
import { LabDockContext, mainWindow } from './LabDock';
import { LabWindows } from './LabWindows';

const mockToast = jest.fn();
const mockPopups: Record<
  string,
  { opened: number; report: (status: ConsoleStatus) => void }
> = {};

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('../../testSupport/controls').controls,
  useToaster: () => mockToast,
}));
jest.mock('../../../debug', () => ({ logger: { error: jest.fn() } }));
jest.mock('../../team-consoles/TeamScenarioContext', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { TeamScenarioContext: createContext(null) };
});
// The connection has specs of its own. Here only what it reports matters.
jest.mock('../console/ConsolePopup', () => {
  const { useEffect, useImperativeHandle, useRef } =
    jest.requireActual<typeof import('react')>('react');
  function Popup({
    connectionId,
    frame,
  }: ComponentProps<typeof import('../console/ConsolePopup').default>) {
    const display = useRef<HTMLDivElement>(null);
    useImperativeHandle(
      frame?.commands,
      () => ({
        focus: () => display.current?.focus(),
        releaseKeys: () => undefined,
        paste: () => undefined,
        ctrlAltDel: () => undefined,
        toggleKeyboard: () => undefined,
      }),
      [],
    );
    // Only a new popup counts as a new connection.
    const isCounted = useRef(false);
    useEffect(() => {
      const opened = mockPopups[connectionId]?.opened ?? 0;
      mockPopups[connectionId] = {
        opened: isCounted.current ? opened : opened + 1,
        report: (status) => frame?.onStatus(status),
      };
      isCounted.current = true;
    });
    return <div ref={display} tabIndex={0} aria-label={connectionId} />;
  }
  return {
    __esModule: true,
    default: Popup,
    consolePageAddress: () => 'console-page',
  };
});

type Updates = ContextType<typeof ScenarioUpdatesContext>;
type TeamUpdates = NonNullable<ContextType<typeof TeamScenarioContext>>;

function InSight() {
  const { consoles, closeConsole, inSight } = useContext(ConsoleContext);
  return (
    <>
      <p data-testid="in sight">{[...inSight].join(' ')}</p>
      {consoles.map(({ id }) => (
        <button key={id} onClick={() => closeConsole(id)}>
          Leave {id}
        </button>
      ))}
    </>
  );
}

function OpenButtons() {
  const { addConsoleWindow } = useContext(ConsoleContext);
  return ['Workstation', 'Router'].map((name) => (
    <button
      key={name}
      data-console-id={name}
      onClick={() =>
        addConsoleWindow(
          name,
          'c',
          'https://console.example.com/',
          name,
          null,
          'RDP',
          'range',
          `lab of ${name}`,
        )
      }
    >
      Open {name}
    </button>
  ));
}

let isNarrow = false;
const covered: boolean[] = [];
const wanted: boolean[] = [];
const setCovered = (is: boolean) => covered.push(is);
const setWanted = (is: boolean) => wanted.push(is);
let labs: Record<string, { name: string; status?: string }> = {};
let slot: HTMLElement | null;

function Lesson({
  isTeam = false,
  hasWindows = true,
  onScenarioEvent,
}: {
  isTeam?: boolean;
  hasWindows?: boolean;
  onScenarioEvent?: ComponentProps<typeof ConsoleProvider>['onScenarioEvent'];
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  const own = useContext(ScenarioUpdatesContext);
  const updates: Updates = { ...own, getUpdates: () => labs };
  const team = {
    getUpdates: (id: string) => ({ [id]: labs[id] }),
  } as Partial<TeamUpdates> as TeamUpdates;
  return (
    <LabDockContext.Provider
      value={{
        slot: hidden.includes(mainWindow) ? null : slot,
        setWanted,
        setCovered,
        hidden,
        setHidden,
      }}
    >
      <ScenarioUpdatesContext.Provider value={updates}>
        <TeamScenarioContext.Provider value={isTeam ? team : null}>
          <ConsoleProvider onScenarioEvent={onScenarioEvent}>
            <OpenButtons />
            <InSight />
            {hasWindows && <LabWindows />}
          </ConsoleProvider>
        </TeamScenarioContext.Provider>
      </ScenarioUpdatesContext.Provider>
    </LabDockContext.Provider>
  );
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const region = () => screen.getByRole('region', { name: / console$/ });
const report = (name: string, status: ConsoleStatus) =>
  act(() => mockPopups[name].report(status));
const wait = (seconds: number) => {
  for (let second = 0; second < seconds; second += 1) {
    act(() => jest.advanceTimersByTime(1000));
  }
};

async function open(name: string, connects = true) {
  await act(async () => fireEvent.click(button(`Open ${name}`)));
  if (connects) report(name, 'connected');
}

beforeEach(() => {
  jest.useFakeTimers();
  document.getElementById = Document.prototype.getElementById;
  isNarrow = false;
  covered.length = 0;
  wanted.length = 0;
  mockToast.mockClear();
  Object.keys(mockPopups).forEach((id) => delete mockPopups[id]);
  labs = {
    'lab of Workstation': { name: 'First lab', status: 'Ready' },
    'lab of Router': { name: 'Second lab', status: 'Ready' },
  };
  slot = document.createElement('div');
  document.body.append(slot);
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      get matches() {
        return isNarrow;
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
  Object.defineProperty(window, 'ResizeObserver', {
    configurable: true,
    value: class {
      observe = () => undefined;
      disconnect = () => undefined;
    },
  });
  Object.defineProperty(window, 'CSS', {
    configurable: true,
    value: { escape: (text: string) => text },
  });
});

afterEach(() => {
  slot?.remove();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('a lesson that a console covers', () => {
  it('is given back when the console goes away with the lesson', async () => {
    const { rerender } = render(<Lesson />);
    await open('Workstation');
    fireEvent.click(button('Expand console'));
    expect(covered.at(-1)).toBe(true);
    rerender(<Lesson hasWindows={false} />);
    expect(covered.at(-1)).toBe(false);
    expect(wanted.at(-1)).toBe(false);
    expect(document.querySelector('[role=region]')).toBeNull();
  });

  it('is given back when the windows fail, and a console opens again', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(<Lesson />);
    await open('Workstation');
    fireEvent.click(button('Expand console'));
    expect(covered.at(-1)).toBe(true);
    const working = labs;
    // The record of a lab that cannot be read breaks the next drawing.
    labs = new Proxy(working, {
      get: () => {
        throw new Error('The record cannot be read.');
      },
    });
    rerender(<Lesson />);
    expect(covered.at(-1)).toBe(false);
    expect(wanted.at(-1)).toBe(false);
    expect(document.querySelector('[role=region]')).toBeNull();

    labs = working;
    await open('Workstation');
    expect(region()).toHaveAccessibleName('Workstation console');
    expect(slot).toContainElement(region());
  });
});

describe('a lost connection', () => {
  const gone = { error: 'UPSTREAM_TIMEOUT' };

  it('is tried three times, then waits, and Reconnect counts again', async () => {
    render(<Lesson />);
    await open('Workstation');
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      report('Workstation', gone);
      expect(region()).toHaveTextContent(
        `Trying again in 10 seconds. Try ${attempt} of 3.`,
      );
      wait(9);
      expect(region()).toHaveTextContent('Trying again in 1 second.');
      expect(mockPopups['Workstation'].opened).toBe(attempt);
      wait(1);
      expect(mockPopups['Workstation'].opened).toBe(attempt + 1);
    }
    report('Workstation', gone);
    expect(region()).toHaveTextContent('UPSTREAM_TIMEOUT');
    wait(60);
    expect(mockPopups['Workstation'].opened).toBe(4);
    fireEvent.click(button('Reconnect'));
    expect(mockPopups['Workstation'].opened).toBe(5);
    report('Workstation', gone);
    expect(region()).toHaveTextContent('Try 1 of 3.');
  });

  it.each([
    ['is stopped', { name: 'First lab', status: 'Stopped' }, true],
    ['is being deleted', { name: 'First lab', status: 'Deleting' }, true],
    ['has an error', { name: 'First lab', status: 'Error' }, false],
    ['is not known', undefined, false],
  ])('when the lab %s', async (_state, lab, isOver) => {
    if (lab) labs['lab of Workstation'] = lab;
    else delete labs['lab of Workstation'];
    render(<Lesson />);
    await open('Workstation');
    // A console that works is left alone whatever the lab says.
    expect(within(region()).getByRole('status')).toHaveTextContent('Connected');
    report('Workstation', gone);
    expect(within(region()).getByRole('status')).toHaveTextContent(
      isOver ? 'Ended' : 'Disconnected, trying again',
    );
    wait(15);
    expect(mockPopups['Workstation'].opened).toBe(isOver ? 1 : 2);
  });

  it('is not tried by itself after a refused login', async () => {
    const refused: ConsoleStatus = {
      error: 'The login did not work.',
      isRefused: true,
    };
    render(<Lesson />);
    await open('Workstation', false);
    for (let opened = 1; opened <= 2; opened += 1) {
      report('Workstation', refused);
      expect(region()).toHaveTextContent('The login did not work.');
      expect(region()).not.toHaveTextContent('Trying again');
      wait(60);
      expect(mockPopups['Workstation'].opened).toBe(opened);
      fireEvent.click(button('Reconnect'));
      expect(mockPopups['Workstation'].opened).toBe(opened + 1);
    }

    // A refusal also ends the tries that a lost connection started.
    report('Workstation', gone);
    wait(10);
    expect(mockPopups['Workstation'].opened).toBe(4);
    report('Workstation', refused);
    wait(60);
    expect(mockPopups['Workstation'].opened).toBe(4);
  });

  it('is not tried any more once the lesson is closed', async () => {
    const { unmount } = render(<Lesson />);
    await open('Workstation');
    report('Workstation', gone);
    unmount();
    wait(30);
    expect(mockPopups['Workstation'].opened).toBe(1);
  });
});

describe('the keyboard in a console', () => {
  it('leaves by Ctrl+Alt+Shift but not by a letter typed with AltGr', async () => {
    render(<Lesson />);
    await open('Workstation');
    const display = screen.getByLabelText('Workstation');
    act(() => display.focus());
    const keys = { ctrlKey: true, altKey: true, shiftKey: true };
    fireEvent.keyDown(display, { ...keys, key: '|', modifierAltGraph: true });
    expect(display).toHaveFocus();
    fireEvent.keyDown(display, { ...keys, key: 'Shift' });
    expect(button('Console options')).toHaveFocus();
  });
});

describe('the lesson', () => {
  const seen = () => screen.getByTestId('in sight').textContent;

  it('knows which consoles are in sight', async () => {
    const { rerender } = render(<Lesson />);
    expect(seen()).toBe('');
    await open('Workstation');
    expect(seen()).toBe('Workstation');
    await open('Router');
    expect(seen()).toBe('Router');
    fireEvent.click(button('Float console'));
    // The floating one can lie over the docked one.
    expect(seen()).toBe('Router');
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Router console' })).getByRole(
        'button',
        { name: 'Expand console' },
      ),
    );
    expect(seen()).toBe('Router');
    rerender(<Lesson hasWindows={false} />);
    expect(seen()).toBe('');
  });

  it('does not see a docked console whose place is hidden', async () => {
    render(<Lesson />);
    await open('Workstation');
    await open('Router');
    fireEvent.click(button('Float console'));
    fireEvent.click(button('Open Workstation'));
    expect(seen()).toBe('Workstation');
    fireEvent.click(
      within(
        screen.getByRole('region', { name: 'Workstation console' }),
      ).getByRole('button', { name: 'Close lab panel' }),
    );
    // The floating console is behind it by its order, but nothing covers it now.
    expect(seen()).toBe('Router');

    // A lesson that asks for the hidden console asks for its place as well.
    fireEvent.click(button('Open Workstation'));
    expect(seen()).toBe('Workstation');
    expect(screen.getByLabelText('Workstation')).toHaveFocus();
    expect(mockPopups['Workstation'].opened).toBe(1);
    expect(mockPopups['Router'].opened).toBe(1);
  });

  it('shows the hidden place again for a floating console that is docked', async () => {
    render(<Lesson />);
    await open('Workstation');
    await open('Router');
    fireEvent.click(button('Float console'));
    fireEvent.click(
      within(
        screen.getByRole('region', { name: 'Workstation console' }),
      ).getByRole('button', { name: 'Close lab panel' }),
    );
    expect(seen()).toBe('Router');

    fireEvent.click(button('Dock console'));
    expect(seen()).toBe('Router');
    expect(region()).toHaveAccessibleName('Router console');
    expect(button('Float console')).toHaveFocus();
    expect(screen.getByRole('tablist', { name: 'Consoles' })).toBeVisible();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(mockPopups['Workstation'].opened).toBe(1);
    expect(mockPopups['Router'].opened).toBe(1);
  });

  const layer = (name: string) =>
    Number(
      getComputedStyle(screen.getByRole('region', { name: `${name} console` }))
        .zIndex,
    );

  it.each(['floating', 'docked'])(
    'gets a %s console back from under a floating one without ending it',
    async (place) => {
      render(<Lesson />);
      await open('Workstation');
      if (place === 'floating') fireEvent.click(button('Float console'));
      await open('Router');
      fireEvent.click(button('Float console'));
      // Both can have the same place, so only the one in front is in sight.
      expect(seen()).toBe('Router');

      fireEvent.click(button('Open Workstation'));
      expect(seen()).toBe('Workstation');
      expect(layer('Workstation')).toBeGreaterThan(layer('Router'));
      expect(screen.getByLabelText('Workstation')).toHaveFocus();

      fireEvent.pointerDown(
        screen.getByRole('region', { name: 'Router console' }),
      );
      expect(seen()).toBe('Router');
      expect(mockPopups['Workstation'].opened).toBe(1);
      expect(mockPopups['Router'].opened).toBe(1);
    },
  );

  it('sees the next console once the one in front is closed', async () => {
    render(<Lesson />);
    await open('Workstation');
    await open('Router');
    fireEvent.click(button('Float console'));
    fireEvent.click(button('Open Workstation'));
    fireEvent.click(button('Leave Workstation'));
    expect(seen()).toBe('Router');
  });

  it('gets a floating console back in a narrow window', async () => {
    const { rerender } = render(<Lesson />);
    await open('Workstation');
    await open('Router');
    fireEvent.click(button('Float console'));
    fireEvent.click(button('Open Workstation'));
    isNarrow = true;
    rerender(<Lesson />);
    fireEvent.click(button('Back to the lesson'));
    expect(seen()).toBe('');
    fireEvent.click(button('Open Router'));
    expect(seen()).toBe('Router');
  });

  it('closes a console and keeps the focus on its button', async () => {
    render(<Lesson />);
    await open('Workstation');
    await open('Router');
    fireEvent.click(button('Leave Router'));
    expect(seen()).toBe('Workstation');
    expect(button('Open Router')).toHaveFocus();
    // The last console takes the window with it.
    fireEvent.click(button('Leave Workstation'));
    expect(seen()).toBe('');
    expect(screen.queryByRole('region')).toBeNull();
    expect(button('Open Workstation')).toHaveFocus();
  });
});

describe('the windows', () => {
  it('open once for a double click, and two machines open at once', async () => {
    const statements: unknown[] = [];
    const finish: (() => void)[] = [];
    render(
      <Lesson
        onScenarioEvent={(type, _lab, details) => {
          statements.push([type, details?.connectionId]);
          return new Promise((resolve) => finish.push(resolve));
        }}
      />,
    );
    fireEvent.click(button('Open Workstation'));
    fireEvent.click(button('Open Workstation'));
    fireEvent.click(button('Open Router'));
    // The windows do not wait for a course that has not answered yet.
    await act(async () => undefined);
    expect(mockPopups['Workstation']?.opened).toBe(1);
    expect(mockPopups['Router']?.opened).toBe(1);
    await act(async () => finish.forEach((done) => done()));
    expect(screen.getByRole('tablist', { name: 'Consoles' })).toBeVisible();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(mockPopups['Workstation'].opened).toBe(1);
    expect(mockPopups['Router'].opened).toBe(1);
    expect(statements).toEqual([
      ['console_open', 'Workstation'],
      ['console_open', 'Router'],
    ]);

    // A closed console can be opened again.
    fireEvent.click(button('Close Router'));
    fireEvent.click(button('Open Router'));
    await act(async () => finish.forEach((done) => done()));
    expect(mockPopups['Router'].opened).toBe(2);
    expect(statements).toHaveLength(3);
  });

  it('give the focus to the docked console that was asked for', async () => {
    render(<Lesson />);
    await open('Workstation');
    await open('Router');
    fireEvent.click(button('Open Workstation'));
    expect(region()).toHaveAccessibleName('Workstation console');
    expect(screen.getByLabelText('Workstation')).toHaveFocus();
    fireEvent.click(button('Open Router'));
    expect(screen.getByLabelText('Router')).toHaveFocus();
  });

  it('name the lab of each console in a team lesson', async () => {
    render(<Lesson isTeam />);
    await open('Workstation');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      'First lab',
    );
    await open('Router');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      'Second lab',
    );
  });

  it('offer full screen only where the browser allows it', async () => {
    render(<Lesson />);
    await open('Workstation');
    fireEvent.click(button('Console options'));
    expect(
      screen.queryByRole('button', { name: 'Full screen' }),
    ).not.toBeInTheDocument();
    fireEvent.click(button('Console options'));

    Object.defineProperty(document, 'fullscreenEnabled', {
      configurable: true,
      value: true,
    });
    await open('Router');
    fireEvent.click(button('Console options'));
    expect(button('Full screen')).toBeInTheDocument();
    Reflect.deleteProperty(document, 'fullscreenEnabled');
  });

  it('tell when full screen is refused, and follow a refused end', async () => {
    const allow = (target: object, name: string, value: unknown) =>
      Object.defineProperty(target, name, { configurable: true, value });
    const refuse = async () => {
      throw new TypeError('Not allowed.');
    };
    allow(document, 'fullscreenEnabled', true);
    allow(Element.prototype, 'requestFullscreen', refuse);
    render(<Lesson />);
    await open('Workstation');
    const choose = async (name: string) => {
      fireEvent.click(button('Console options'));
      await act(async () => fireEvent.click(button(name)));
    };
    await choose('Full screen');
    expect(mockToast).toHaveBeenCalledWith({
      message: 'Full screen is not allowed here.',
      severity: 'warning',
    });
    expect(covered.at(-1)).toBe(false);

    allow(Element.prototype, 'requestFullscreen', async () => undefined);
    allow(document, 'exitFullscreen', refuse);
    await choose('Full screen');
    expect(covered.at(-1)).toBe(true);
    await choose('Exit full screen');
    expect(covered.at(-1)).toBe(false);
    Reflect.deleteProperty(document, 'fullscreenEnabled');
    Reflect.deleteProperty(document, 'exitFullscreen');
    Reflect.deleteProperty(Element.prototype, 'requestFullscreen');
  });

  it('keep one connection when development mounts them twice', async () => {
    render(
      <StrictMode>
        <Lesson />
      </StrictMode>,
    );
    await open('Workstation');
    const { opened } = mockPopups['Workstation'];
    fireEvent.click(button('Float console'));
    fireEvent.click(button('Expand console'));
    fireEvent.click(button('Restore console'));
    fireEvent.click(button('Dock console'));
    expect(mockPopups['Workstation'].opened).toBe(opened);
    expect(slot).toContainElement(screen.getByLabelText('Workstation'));
  });

  it('keep the focus on the button when development mounts them twice', async () => {
    render(
      <StrictMode>
        <Lesson />
      </StrictMode>,
    );
    await open('Workstation');
    fireEvent.click(button('Float console'));
    expect(button('Dock console')).toHaveFocus();
    fireEvent.click(button('Dock console'));
    expect(button('Float console')).toHaveFocus();
  });
});
