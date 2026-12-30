import '@testing-library/jest-dom';
import { createRef, type ComponentProps } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LabFrame, type LabFrameHandle } from './LabFrame';
import { LabDemo, machine, service } from './LabDemo';
import type { LabConnection, LabMachine } from './labTypes';

jest.mock(
  '@rapid-cmi5/ui',
  () => jest.requireActual('../../testSupport/controls').controls,
);

type FrameProps = ComponentProps<typeof LabFrame>;

const workstation = (connection: LabConnection): LabMachine => ({
  id: 'desktop',
  name: 'Workstation 01',
  kind: 'machine',
  protocol: 'RDP',
  connection,
});
const connected = workstation({ kind: 'connected' });
const nothing = () => undefined;

function frame(props: Partial<FrameProps> = {}) {
  return (
    <LabFrame
      title="Network foundations"
      machines={[connected]}
      activeId="desktop"
      onShowMachine={nothing}
      view="docked"
      onViewChange={nothing}
      onBack={nothing}
      onClose={nothing}
      onRectChange={nothing}
      onReconnect={nothing}
      onFocusConsole={nothing}
      {...props}
    >
      <button>Machine display</button>
    </LabFrame>
  );
}

function demo(props: ComponentProps<typeof LabDemo> = {}) {
  const asked: string[] = [];
  render(<LabDemo {...props} asked={(what) => asked.push(what)} />);
  return { user: userEvent.setup(), asked };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const tab = (name: string | RegExp) => screen.getByRole('tab', { name });
const display = () => screen.getByRole('application');
const region = () => screen.getByRole('region', { name: / console$/ });

/** The names of the buttons above the machine bar, in their order. */
const headerButtons = () =>
  within(
    screen.getByRole('heading', { level: 2 }).parentElement ?? document.body,
  )
    .getAllByRole('button')
    .map((one) => one.getAttribute('aria-label') ?? one.textContent);

const { ResizeObserver } = window;
beforeEach(() => {
  window.ResizeObserver = class {
    observe = jest.fn();
    unobserve = jest.fn();
    disconnect = jest.fn();
  };
  // The test setup replaces getElementById, which names an element by its heading.
  document.getElementById = Document.prototype.getElementById;
});

afterEach(() => {
  window.ResizeObserver = ResizeObserver;
  jest.useRealTimers();
});

describe('the header', () => {
  const always = ['Autograders, 2 of 5 done', 'Console options'];
  const [tasks, options] = always;

  it.each<[string, ComponentProps<typeof LabDemo>, string[]]>([
    [
      'docked',
      {},
      [tasks, 'Float console', 'Expand console', options, 'Close lab panel'],
    ],
    [
      'floating',
      { view: 'floating' },
      [
        'Move console with arrow keys',
        tasks,
        'Dock console',
        'Expand console',
        options,
        'Close lab panel',
      ],
    ],
    [
      'full',
      { view: 'full' },
      [tasks, 'Restore console', options, 'Close lab panel'],
    ],
    ['in its own tab', { view: 'tab' }, [tasks, 'Dock', options]],
    [
      'in its own narrow tab',
      { view: 'tab', narrow: true },
      [tasks, 'Dock', options],
    ],
    [
      'narrow',
      { view: 'floating', narrow: true },
      ['Back to the lesson', tasks, options, 'Close lab panel'],
    ],
    ['in full screen', { fullScreen: true }, always],
  ])('offers what fits a window that is %s', (_name, props, names) => {
    demo(props);
    expect(headerButtons()).toEqual(names);
  });

  it('restores the view the console was expanded from', async () => {
    const { user, asked } = demo();
    await user.click(button('Float console'));
    await user.click(button('Expand console'));
    await user.click(button('Restore console'));
    await user.click(button('Dock console'));
    expect(asked).toEqual([
      'view floating',
      'view full',
      'view floating',
      'view docked',
    ]);
  });

  it('keeps going back to the lesson apart from closing', async () => {
    const { user, asked } = demo({ narrow: true });
    await user.click(button('Back to the lesson'));
    await user.click(button('Close Workstation 01'));
    expect(asked).toEqual(['back', 'close']);
  });

  it('closes one machine with a double click', async () => {
    const { user, asked } = demo();
    await user.click(button('Close Workstation 01'));
    // The second click lands on the button that has taken the place of the first.
    fireEvent.click(button('Close Web service'), { detail: 2 });
    expect(asked).toEqual(['close']);
    expect(region()).toHaveAccessibleName('Web service console');
    // A click of its own still closes the next one.
    await user.click(button('Close Web service'));
    expect(asked).toEqual(['close', 'close']);
  });

  it('leaves typing in the selected machine when another is closed by pointer', async () => {
    const { user } = demo({
      machines: [connected, service, machine('other', 'Router')],
    });
    await user.click(display());
    await user.click(button('Close Web service'));
    expect(display()).toHaveFocus();
    expect(region()).toHaveAccessibleName('Workstation 01 console');
  });

  it('moves keyboard focus without selecting the neighbour of a background tab', async () => {
    const { user } = demo({
      machines: [connected, service, machine('other', 'Router')],
    });
    act(() => tab('Web service SSH').focus());
    await user.keyboard('{Delete}');
    expect(tab('Router RDP')).toHaveFocus();
    expect(tab('Router RDP')).toHaveAttribute('aria-selected', 'false');
    expect(tab('Workstation 01 RDP')).toHaveAttribute('aria-selected', 'true');
  });

  it('moves focus to the surviving tab and leaves Enter safe', async () => {
    const { user, asked } = demo();
    await user.click(button('Close Workstation 01'));
    expect(tab('Web service SSH')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(asked).toEqual(['close']);
  });

  it('keeps one tab stop and announces Delete to close the selected console', async () => {
    const { user } = demo();
    const first = tab('Workstation 01 RDP');
    const second = tab('Web service SSH');
    expect(first).toHaveAccessibleDescription(/Delete/);
    expect(first.tabIndex).toBe(0);
    expect(second.tabIndex).toBe(-1);
    expect(button('Close Web service').tabIndex).toBe(-1);
    await user.click(first);
    await user.keyboard('{ArrowLeft}');
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowRight}');
    expect(first).toHaveFocus();
    await user.keyboard('{End}{Delete}');
    expect(second).not.toBeInTheDocument();
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-selected', 'true');
  });

  it('shows the task count only once it is known, and opens the list', async () => {
    const { rerender } = render(frame());
    expect(screen.queryByRole('button', { name: /^Autograders/ })).toBeNull();
    rerender(frame({ tasks: { done: 0, total: 1, list: 'Save the report' } }));
    const count = button('Autograders, 0 of 1 done');
    expect(count).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(count);
    expect(count).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('region', { name: 'Autograders' }),
    ).toHaveTextContent('Save the report');
  });

  it('moves the focus to Options when the focused control goes away', () => {
    const { rerender } = render(frame());
    act(() => button('Expand console').focus());
    rerender(frame({ narrow: true }));
    expect(button('Console options')).toHaveFocus();
  });
});

describe('the options', () => {
  it('say how to leave the console by keyboard', async () => {
    const { user } = demo();
    await user.click(button('Console options'));
    expect(
      screen.getByText(
        'To leave the console by keyboard, press Ctrl+Alt+Shift.',
      ),
    ).toBeVisible();
  });

  it('open inside the frame with the focus on the first one', async () => {
    const { user } = demo();
    await user.click(button('Console options'));
    expect(button('Open in new tab')).toHaveFocus();
    expect(region()).toContainElement(button('Open in new tab'));
  });

  it('close on Escape, which goes no further', async () => {
    let outside = 0;
    render(<div onKeyDown={() => (outside += 1)}>{frame()}</div>);
    const user = userEvent.setup();
    await user.click(button('Console options'));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Console options' })).toBeNull();
    expect(button('Console options')).toHaveFocus();
    expect(outside).toBe(0);
    await user.keyboard('{Escape}');
    expect(outside).toBe(1);
  });

  it('close when the learner goes elsewhere by pointer or by Tab', async () => {
    const { user } = demo();
    const list = () => screen.queryByRole('group', { name: 'Console options' });
    await user.click(button('Console options'));
    await user.click(display());
    expect(list()).toBeNull();
    await user.click(button('Console options'));
    act(() => button('Show on-screen keyboard').focus());
    await user.tab();
    expect(list()).toBeNull();
    expect(tab('Workstation 01 RDP')).toHaveFocus();
    await user.click(button('Console options'));
    await user.click(button('Console options'));
    expect(list()).toBeNull();
  });

  it('let an action send the focus on', async () => {
    const onPaste = () => button('Machine display').focus();
    render(frame({ onPaste }));
    await userEvent.click(button('Console options'));
    await userEvent.click(button('Paste'));
    expect(button('Machine display')).toHaveFocus();
  });

  it.each<[string, string, Partial<FrameProps>]>([
    ['Open in new tab', 'the page gets narrow', { narrow: true }],
    [
      'Reconnect',
      'the lab ends',
      { machines: [workstation({ kind: 'ended' })] },
    ],
  ])('close when %s goes away because %s', async (name, _why, after) => {
    const { rerender } = render(frame());
    await userEvent.click(button('Console options'));
    act(() => button(name).focus());
    rerender(frame(after));
    expect(screen.queryByRole('group', { name: 'Console options' })).toBeNull();
    expect(button('Console options')).toHaveFocus();
  });

  it('do nothing for a machine that is not connected', async () => {
    let pasted = 0;
    const onPaste = () => (pasted += 1);
    const machines = [workstation({ kind: 'connecting' })];
    render(frame({ onPaste, machines }));
    await userEvent.click(button('Console options'));
    expect(button('Paste')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Reconnect')).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(button('Paste'));
    expect(pasted).toBe(0);
    expect(button('Paste')).toBeVisible();
  });

  it('leave out what has no handler, no start time or no room', async () => {
    render(frame({ narrow: true }));
    await userEvent.click(button('Console options'));
    const list = screen.getByRole('group', { name: 'Console options' });
    expect(
      within(list)
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(['Reconnect']);
  });

  it('show the session clock, which goes on', async () => {
    render(frame({ startedAt: Date.now() - 3_725_000 }));
    expect(screen.queryByRole('timer')).toBeNull();
    await userEvent.click(button('Console options'));
    await userEvent.click(button('Show session clock'));
    const first = screen.getByRole('timer').textContent;
    expect(first).toMatch(/^01:02:\d\d$/);
    await waitFor(
      () => expect(screen.getByRole('timer').textContent).not.toBe(first),
      { timeout: 4000 },
    );
  });
});

describe('the machines', () => {
  it('switch in the bar and name the region, the state and Close', async () => {
    const { user } = demo();
    expect(tab('Workstation 01 RDP')).toHaveAttribute('aria-selected', 'true');
    await user.click(tab('Web service SSH'));
    expect(tab('Web service SSH')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Workstation 01 RDP')).toHaveAttribute('aria-selected', 'false');
    expect(region()).toHaveAccessibleName('Web service console');
    expect(screen.getAllByText('SSH')).toHaveLength(2);
    expect(button('Close Web service')).toBeVisible();
  });

  it('say in words which one is not connected', () => {
    const second = {
      ...workstation({ kind: 'lost' }),
      id: 'b',
      name: 'Second',
    };
    render(frame({ machines: [connected, second] }));
    expect(tab(/^Second/)).toHaveTextContent('Disconnected');
    expect(screen.getByRole('status')).toHaveTextContent(/^Connected$/);
  });

  it('fall back to the first one, and draw nothing without any', () => {
    const { rerender } = render(frame({ activeId: 'gone' }));
    expect(region()).toHaveAccessibleName('Workstation 01 console');
    rerender(frame({ machines: [] }));
    expect(screen.queryByRole('region')).toBeNull();
  });
});

describe('the state', () => {
  it.each<[LabConnection, string, string, string | null]>([
    [{ kind: 'connecting' }, 'Connecting', 'Connecting', null],
    [
      { kind: 'connecting', slow: true },
      'Still connecting',
      'Still connecting',
      'Reconnect',
    ],
    [{ kind: 'lost' }, 'Console disconnected', 'Disconnected', 'Reconnect'],
    [
      { kind: 'lost', retry: { attempt: 1, of: 3, seconds: 8 } },
      'Console disconnected',
      'Disconnected, trying again',
      'Reconnect now',
    ],
    [{ kind: 'ended' }, 'This lab has ended', 'Ended', null],
  ])('%j is shown and read out', (connection, heading, status, action) => {
    render(frame({ machines: [workstation(connection)] }));
    const panel = screen.getByRole('group', { name: heading });
    expect(screen.getByRole('status')).toHaveTextContent(status);
    expect(
      within(panel)
        .queryAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(action ? [action] : []);
    expect(screen.getByText('Machine display')).not.toBeVisible();
  });

  it('counts down without changing what is read out', () => {
    const at = (seconds: number) =>
      frame({
        machines: [
          workstation({
            kind: 'lost',
            reason: 'UPSTREAM_TIMEOUT',
            retry: { attempt: 2, of: 3, seconds },
          }),
        ],
      });
    const { rerender } = render(at(2));
    const read = screen.getByRole('status').textContent;
    expect(screen.getByText(/in 2 seconds. Try 2 of 3/)).toBeVisible();
    expect(screen.getByText('UPSTREAM_TIMEOUT')).toBeVisible();
    rerender(at(1));
    expect(screen.getByText(/in 1 second. Try 2 of 3/)).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(read ?? '');
  });

  it('offers no reconnect once the lab has ended', async () => {
    render(frame({ machines: [workstation({ kind: 'ended' })] }));
    await userEvent.click(button('Console options'));
    expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull();
  });

  it('keeps the same console in every view', async () => {
    const { user } = demo();
    const before = display();
    for (const name of [
      'Float console',
      'Expand console',
      'Restore console',
      'Dock console',
      'Console options',
      'Open in new tab',
      'Dock',
    ]) {
      await user.click(button(name));
      expect(display()).toBe(before);
    }
  });

  it('keeps the console mounted while it is lost', () => {
    const { rerender } = render(frame());
    const before = button('Machine display');
    rerender(frame({ machines: [workstation({ kind: 'lost' })] }));
    rerender(frame());
    expect(button('Machine display')).toBe(before);
  });

  it('leads the focus from the console to the panel and back', async () => {
    const { user, asked } = demo();
    act(() => display().focus());
    // The connection is lost without a click, so the focus is still in the console.
    fireEvent.click(button('Lose the connection'));
    const panel = screen.getByRole('group', { name: 'Console disconnected' });
    expect(panel).toHaveFocus();
    await user.keyboard(' {Enter}');
    expect(asked).toEqual([]);
    await user.tab();
    await user.keyboard('{Enter}');
    expect(asked).toEqual(['reconnect']);
    expect(screen.getByRole('group', { name: 'Connecting' })).toHaveFocus();
    await screen.findByText('Connected');
    expect(display()).toHaveFocus();
  });

  it.each([
    ['takes the focus when it is still in the panel', false, 1],
    ['leaves the focus where the learner took it', true, 0],
  ])('after a retry by itself %s', (_name, goesAway, taken) => {
    let focused = 0;
    const at = (connection: LabConnection) =>
      frame({
        machines: [workstation(connection)],
        onFocusConsole: () => (focused += 1),
      });
    const retry = { attempt: 1, of: 3, seconds: 1 };
    const { rerender } = render(at({ kind: 'lost', retry }));
    act(() => button('Reconnect now').focus());
    rerender(at({ kind: 'connecting' }));
    expect(screen.getByRole('group', { name: 'Connecting' })).toHaveFocus();
    if (goesAway) act(() => button('Console options').focus());
    rerender(at({ kind: 'connected' }));
    expect(focused).toBe(taken);
  });

  it('leaves the focus alone when it is elsewhere', async () => {
    const { user } = demo();
    await user.click(button('Lose the connection'));
    expect(button('Lose the connection')).toHaveFocus();
  });
});

describe('the keyboard', () => {
  it('reaches the machine with Tab and Escape while the console has the focus', async () => {
    const { user } = demo();
    act(() => display().focus());
    await user.keyboard('{Escape}');
    expect(display()).toHaveTextContent('Escape');
    await user.keyboard('{Tab}');
    expect(display()).toHaveTextContent('Tab');
    expect(display()).toHaveFocus();
  });

  it('gets to Options and to the console through the handle', () => {
    const ref = createRef<LabFrameHandle>();
    let focused = 0;
    const withRef = (connection: LabConnection) => (
      <LabFrame
        {...frame().props}
        ref={ref}
        onFocusConsole={() => (focused += 1)}
        machines={[workstation(connection)]}
      />
    );
    const { rerender } = render(withRef({ kind: 'connecting' }));
    act(() => ref.current?.focusConsole());
    expect(screen.getByRole('group', { name: 'Connecting' })).toHaveFocus();
    act(() => ref.current?.focusHeader());
    expect(button('Console options')).toHaveFocus();
    rerender(withRef({ kind: 'connected' }));
    expect(focused).toBe(0);
    act(() => ref.current?.focusConsole());
    expect(focused).toBe(1);
  });
});

describe('the options and the open tasks', () => {
  it('close before the window goes to another place', async () => {
    const { asked } = demo();
    fireEvent.click(button('Console options'));
    // A click by script leaves the pointer and the focus where they are.
    fireEvent.click(button('Expand console'));
    expect(asked).toEqual(['view full']);
    expect(
      screen.queryByRole('group', { name: 'Console options' }),
    ).not.toBeInTheDocument();
  });

  it('give way to a console that is hidden behind the tasks', () => {
    const handle = createRef<LabFrameHandle>();
    // A very low window hides the console while the tasks are open.
    const focusDisplay = () => {
      if (!screen.queryByRole('region', { name: 'Autograders' })) {
        button('Machine display').focus();
      }
    };
    render(
      frame({
        ref: handle,
        onFocusConsole: focusDisplay,
        tasks: { done: 0, total: 1, list: 'Find the file' },
      }),
    );
    fireEvent.click(button('Autograders, 0 of 1 done'));
    act(() => handle.current?.focusConsole());
    expect(button('Machine display')).toHaveFocus();
  });
});

it('the demo stops every try to reconnect when it goes away', () => {
  jest.useFakeTimers();
  const { unmount } = render(<LabDemo />);
  const before = jest.getTimerCount();
  for (const name of ['Workstation 01 RDP', 'Web service SSH']) {
    fireEvent.click(tab(name));
    fireEvent.click(button('Lose the connection'));
    fireEvent.click(button('Reconnect'));
  }
  expect(jest.getTimerCount()).toBe(before + 2);
  unmount();
  expect(jest.getTimerCount()).toBeLessThanOrEqual(before);
});

describe('a floating window', () => {
  // The window of jsdom is 1024 by 768.
  const rect = { x: 100, y: 100, width: 500, height: 400 };
  const place = () => {
    const { left, top, width, height } = region().style;
    return [left, top, width, height].map(parseFloat);
  };

  it('moves and resizes by arrow keys, further with Shift', async () => {
    const { user } = demo({ view: 'floating', rect });
    act(() => button('Move console with arrow keys').focus());
    await user.keyboard('{ArrowRight}{ArrowDown}{Shift>}{ArrowRight}{/Shift}');
    expect(place()).toEqual([160, 112, 500, 400]);
    act(() => button('Resize console with arrow keys').focus());
    await user.keyboard('{ArrowLeft}{Shift>}{ArrowDown}{/Shift}');
    expect(place()).toEqual([160, 112, 488, 448]);
  });

  it('stays inside a smaller browser window and gets its place back', () => {
    const before = [window.innerWidth, window.innerHeight];
    const resize = (width: number, height: number) =>
      act(() => {
        window.innerWidth = width;
        window.innerHeight = height;
        window.dispatchEvent(new Event('resize'));
      });
    try {
      let changes = 0;
      const onRectChange = () => (changes += 1);
      render(frame({ view: 'floating', rect, onRectChange }));
      expect(place()).toEqual([100, 100, 500, 400]);
      resize(560, 420);
      expect(place()).toEqual([52, 12, 500, 400]);
      resize(1024, 768);
      expect(place()).toEqual([100, 100, 500, 400]);
      expect(changes).toBe(0);
    } finally {
      resize(before[0], before[1]);
    }
  });

  it('asks to come to the front when it is used', async () => {
    let raised = 0;
    const onRaise = () => (raised += 1);
    const { rerender } = render(frame({ view: 'docked', onRaise }));
    await userEvent.click(button('Machine display'));
    expect(raised).toBe(0);
    rerender(frame({ view: 'floating', onRaise }));
    await userEvent.click(button('Machine display'));
    expect(raised).toBeGreaterThan(0);
  });
});
