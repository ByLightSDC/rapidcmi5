import { createPortal } from 'react-dom';
import { useWorkspacePanels } from './WorkspacePanels';
import { StrictMode, useLayoutEffect, useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import type { ActionFailure } from './FailureNotice';
import type {
  CloseProjectResult,
  CloseRisk,
  EditorActions,
  OpenProject,
} from './hostOptions';
import { FixtureFrame, projects, useFixtureHost } from './test/hostFixture';
import { mockMedia, narrowWindow, wideWindow } from './test/media';

// Jest picks the server build of the library, which computes no layout. The
// browser build runs here as it does in the app.
jest.mock('react-resizable-panels', () =>
  jest.requireActual(
    '../../../../../node_modules/react-resizable-panels/dist/react-resizable-panels.browser.cjs.js',
  ),
);

// jsdom measures nothing, so a spec sets the width of the body itself.
let mockBodyWidth: number | undefined;
jest.mock('../hooks/useElementWidth', () => ({
  useElementWidth: () => ({ ref: { current: null }, width: mockBodyWidth }),
}));

type FrameProps = Parameters<typeof FixtureFrame>[0];
type FixtureOptions = Parameters<typeof useFixtureHost>[0];

const actions = {
  onRecentProjects: jest.fn(),
  onProjectSettings: jest.fn(),
  onCloseProject: jest.fn(),
  onDeleteProject: jest.fn(),
};

function Subject({
  options = { desktop: true, developerTools: true },
  onProjectChange,
  onEditorActionsChange,
  ...frame
}: Omit<FrameProps, 'host'> & {
  options?: FixtureOptions;
  onProjectChange?: (project: OpenProject | null) => void;
  onEditorActionsChange?: (actions: EditorActions | null) => void;
}) {
  const host = useFixtureHost(options);
  return (
    <FixtureFrame
      actions={actions}
      {...frame}
      host={{
        ...host,
        onProjectChange: onProjectChange ?? host.onProjectChange,
        onEditorActionsChange,
      }}
    />
  );
}

const rail = () => screen.getByRole('toolbar', { name: 'Workspace tools' });
const railNames = () =>
  within(rail())
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label'));
const menuButton = () => screen.getByRole('button', { name: /^Course menu, / });

/**
 * Uses a control from the keyboard. Without a layout every click lies on the
 * resize handle of the side panel, which keeps the click from moving focus.
 */
async function press(control: HTMLElement) {
  act(() => control.focus());
  await userEvent.keyboard('{Enter}');
}

async function openMenu() {
  await press(menuButton());
  return screen.findByRole('menu');
}

const toolNames = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitemcheckbox')
    .map((item) => item.textContent);

beforeEach(() => {
  jest.clearAllMocks();
  mockBodyWidth = undefined;
  mockMedia(wideWindow);
});

describe('which tools the rail and the course menu show', () => {
  it.each([
    [
      'desktop with Developer tools',
      { desktop: true, developerTools: true },
      [
        'Course outline',
        'Project Files',
        'Changes',
        'Source Control',
        'AI Tools',
        'Terminal',
      ],
    ],
    [
      'desktop where the host does not choose, which shows Developer tools',
      { desktop: true },
      [
        'Course outline',
        'Project Files',
        'Changes',
        'Source Control',
        'AI Tools',
        'Terminal',
      ],
    ],
    [
      'desktop without Developer tools, where the chat stays',
      { desktop: true, developerTools: false, hasChat: true },
      ['Course outline', 'Project Files', 'Changes', 'AI chat'],
    ],
    [
      'desktop with AI Tools switched off',
      { desktop: true, developerTools: true, aiEnabled: false },
      [
        'Course outline',
        'Project Files',
        'Changes',
        'Source Control',
        'Terminal',
      ],
    ],
    [
      'the web',
      { desktop: false, developerTools: true },
      ['Course outline', 'Project Files', 'Changes', 'Source Control'],
    ],
  ])('%s', async (_name, options, expected) => {
    const setMedia = mockMedia(wideWindow);
    render(
      <Subject options={options} git={{ kind: 'connected', unpushed: 0 }} />,
    );
    expect(railNames()).toEqual([
      ...expected,
      'Keyboard shortcuts',
      'Settings',
    ]);
    expect(
      within(await openMenu()).queryAllByRole('menuitemcheckbox'),
    ).toHaveLength(0);
    await userEvent.keyboard('{Escape}');
    act(() => setMedia(narrowWindow));
    expect(toolNames(await openMenu()).sort()).toEqual([...expected].sort());
  });
});

describe('the rail', () => {
  it.each(['a narrow window', 'focus mode'])(
    'opens shortcuts from the course menu in %s',
    async (mode) => {
      if (mode === 'a narrow window') mockMedia(narrowWindow);
      render(
        <Subject>
          <PanelControls />
        </Subject>,
      );
      if (mode === 'focus mode')
        await press(
          within(screen.getByRole('banner')).getByRole('button', {
            name: 'Focus',
          }),
        );
      expect(
        screen.queryByRole('toolbar', { name: 'Workspace tools' }),
      ).toBeNull();
      await press(
        within(await openMenu()).getByRole('menuitem', {
          name: 'Keyboard shortcuts',
        }),
      );
      const dialog = await screen.findByRole('dialog', {
        name: 'Keyboard shortcuts',
      });
      expect(dialog).toHaveTextContent('/ on a blank line');
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(menuButton()).toHaveFocus());
    },
  );
  it('opens writing shortcuts and returns focus to the rail on Escape', async () => {
    render(<Subject />);
    const shortcut = within(rail()).getByRole('button', {
      name: 'Keyboard shortcuts',
    });
    await press(shortcut);
    const dialog = await screen.findByRole('dialog', {
      name: 'Keyboard shortcuts',
    });
    expect(dialog).toHaveTextContent('/ on a blank line');
    expect(dialog).not.toHaveTextContent('## + Space');
    expect(dialog).not.toHaveTextContent('- or * + Space');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(shortcut).toHaveFocus());
  });
  it('is one tab stop that the arrow keys, Home and End move inside', async () => {
    const user = userEvent.setup();
    render(<Subject git={{ kind: 'connected', unpushed: 0 }} />);
    const buttons = within(rail()).getAllByRole('button');
    expect(buttons.filter((button) => button.tabIndex === 0)).toEqual([
      buttons[0],
    ]);

    act(() => buttons[0].focus());
    await user.keyboard('{ArrowDown}');
    expect(buttons[1]).toHaveFocus();
    await user.keyboard('{End}');
    expect(buttons[buttons.length - 1]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(buttons[0]).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(buttons[buttons.length - 1]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(buttons[0]).toHaveFocus();
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1);
  });

  it.each([
    [
      { kind: 'connected', unpushed: 1 },
      'Source Control, 1 commit not pushed',
      '1',
    ],
    [
      { kind: 'connected', unpushed: 140 },
      'Source Control, 140 commits not pushed',
      '99+',
    ],
    [{ kind: 'no-remote' }, 'Source Control, no remote', '!'],
    [
      { kind: 'no-push-confirmed' },
      'Source Control, no push confirmed yet',
      '↑',
    ],
    [{ kind: 'unavailable' }, 'Source Control, status unavailable', '?'],
  ] as const)('says the Git state %j', (git, name, badge) => {
    render(<Subject git={git} />);
    expect(screen.getByRole('button', { name })).toHaveTextContent(badge);
  });

  it('opens a tool with its heading focused, and hides it back to its button', async () => {
    const user = userEvent.setup();
    render(<Subject />);
    const files = screen.getByRole('button', { name: 'Project Files' });
    expect(files).toHaveAttribute('aria-pressed', 'false');

    await user.click(files);
    expect(files).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('heading', { name: 'Project Files' }),
    ).toHaveFocus();

    await user.click(files);
    expect(files).toHaveAttribute('aria-pressed', 'false');
    expect(files).toHaveFocus();
    expect(
      screen.queryByRole('heading', { name: 'Project Files' }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['waiting', 'AI Tools, 1 suggested edit'],
    ['elsewhere', 'AI Tools, 1 suggested edit'],
    ['stale', 'AI Tools, working'],
    ['applied', 'AI Tools, working'],
  ] as const)(
    'tells about a suggested edit that is %s while the assistant works',
    (editState, name) => {
      render(
        <Subject options={{ desktop: true, aiThinking: true, editState }} />,
      );
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    },
  );

  it('keeps focus on AI Tools and the terminal, and lets both be open', async () => {
    render(<Subject />);
    const ai = screen.getByRole('button', { name: 'AI Tools' });
    const terminal = screen.getByRole('button', { name: 'Terminal' });
    await press(ai);
    await press(terminal);
    expect(ai).toHaveAttribute('aria-pressed', 'true');
    expect(terminal).toHaveAttribute('aria-pressed', 'true');
    expect(terminal).toHaveFocus();
  });

  it('does nothing while the project opens, and says which step runs', async () => {
    const onShowTool = jest.fn();
    render(
      <Subject openingStep="Reading the Git status…" onShowTool={onShowTool} />,
    );
    const files = screen.getByRole('button', { name: 'Project Files' });
    expect(files).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(files);
    expect(onShowTool).not.toHaveBeenCalled();
    expect(screen.getByText('Reading the Git status…')).toBeInTheDocument();
  });

  it('runs a move once when its button is pressed twice', async () => {
    const onShowTool = jest.fn();
    function Session() {
      const [pending, setPending] = useState<'files'>();
      return (
        <Subject
          pending={pending}
          onShowTool={(tool) => {
            onShowTool(tool);
            setPending('files');
          }}
        />
      );
    }
    render(<Session />);
    await userEvent.dblClick(
      screen.getByRole('button', { name: 'Project Files' }),
    );
    expect(onShowTool).toHaveBeenCalledTimes(1);
  });
});

describe('a window without room for the rail', () => {
  it('returns focus to the course menu after a tool is chosen there', async () => {
    mockMedia(narrowWindow);
    render(<Subject />);
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();

    await press(
      within(await openMenu()).getByRole('menuitemcheckbox', {
        name: 'Project Files',
      }),
    );
    await waitFor(() => expect(menuButton()).toHaveFocus());
    expect(
      screen.getByRole('heading', { name: 'Project Files' }),
    ).toBeInTheDocument();

    await press(
      within(await openMenu()).getByRole('menuitemcheckbox', {
        name: 'Project Files',
      }),
    );
    await waitFor(() => expect(menuButton()).toHaveFocus());
    expect(
      screen.queryByRole('heading', { name: 'Project Files' }),
    ).not.toBeInTheDocument();
  });

  it('keeps focus when zooming in takes the rail away', () => {
    const setMedia = mockMedia(wideWindow);
    render(<Subject />);
    act(() => screen.getByRole('button', { name: 'Terminal' }).focus());
    act(() => setMedia(narrowWindow));
    expect(menuButton()).toHaveFocus();
  });
});

describe('a window without room for the side panel', () => {
  const heading = () =>
    screen.queryByRole('heading', { name: 'Project Files' });

  it('collapses the panel even after a tool was chosen there, and keeps focus', async () => {
    mockBodyWidth = 1200;
    const { rerender } = render(<Subject />);
    await press(screen.getByRole('button', { name: 'Project Files' }));
    expect(heading()).toHaveFocus();

    mockBodyWidth = 700;
    mockMedia(narrowWindow);
    rerender(<Subject />);
    expect(heading()).not.toBeInTheDocument();
    expect(menuButton()).toHaveFocus();

    await press(
      within(await openMenu()).getByRole('menuitemcheckbox', {
        name: 'Project Files',
      }),
    );
    await waitFor(() => expect(heading()).toBeInTheDocument());

    mockBodyWidth = 1200;
    rerender(<Subject />);
    expect(heading()).toBeInTheDocument();
    mockBodyWidth = 700;
    rerender(<Subject />);
    expect(heading()).not.toBeInTheDocument();
  });
});

describe('focus that enters the editor while the side panel lies on top', () => {
  it.each([
    [
      'a control',
      async () => {
        const control = screen.getByRole('button', {
          name: 'A control in the editor',
        });
        act(() => control.focus());
        return control;
      },
    ],
    [
      'the skip link',
      async () => {
        await press(screen.getByRole('link', { name: 'Skip to editor' }));
        return screen.getByRole('region', { name: 'Editor' });
      },
    ],
  ])('puts the panel away and stays there, by %s', async (_name, enter) => {
    mockBodyWidth = 700;
    mockMedia(narrowWindow);
    render(<Subject />);
    await press(
      within(await openMenu()).getByRole('menuitemcheckbox', {
        name: 'Project Files',
      }),
    );
    await waitFor(() => expect(menuButton()).toHaveFocus());
    expect(
      screen.getByRole('heading', { name: 'Project Files' }),
    ).toBeInTheDocument();

    const target = await enter();
    expect(
      screen.queryByRole('heading', { name: 'Project Files' }),
    ).not.toBeInTheDocument();
    expect(target).toHaveFocus();
  });
});

describe('switching Developer tools off', () => {
  it('moves from Source Control to the outline and focuses its heading', () => {
    const { rerender } = render(<Subject initialTool="source-control" />);
    rerender(
      <Subject
        initialTool="source-control"
        options={{ desktop: true, developerTools: false }}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Course outline' }),
    ).toHaveFocus();
    expect(screen.queryByText('Source Control')).not.toBeInTheDocument();
  });

  it('focuses the outline that was already open beside the terminal', async () => {
    const { rerender } = render(<Subject />);
    await press(screen.getByRole('button', { name: 'Terminal' }));
    rerender(<Subject options={{ desktop: true, developerTools: false }} />);
    expect(
      screen.getByRole('heading', { name: 'Course outline' }),
    ).toHaveFocus();
  });

  it('focuses the outline in a window without room for the rail', () => {
    mockBodyWidth = 700;
    mockMedia(narrowWindow);
    const { rerender } = render(<Subject initialTool="source-control" />);
    act(() =>
      screen.getByRole('button', { name: 'A control in the editor' }).focus(),
    );
    rerender(
      <Subject
        initialTool="source-control"
        options={{ desktop: true, developerTools: false }}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Course outline' }),
    ).toHaveFocus();
  });

  it('works the same when the host had not chosen before', () => {
    const { rerender } = render(
      <Subject initialTool="source-control" options={{ desktop: true }} />,
    );
    rerender(
      <Subject
        initialTool="source-control"
        options={{ desktop: true, developerTools: false }}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Course outline' }),
    ).toHaveFocus();
  });

  it('hides the open panels of the developer tools', async () => {
    const { rerender } = render(<Subject />);
    await userEvent.click(screen.getByRole('button', { name: 'AI Tools' }));
    await userEvent.click(screen.getByRole('button', { name: 'Terminal' }));
    rerender(<Subject options={{ desktop: true, developerTools: false }} />);
    rerender(<Subject />);
    for (const name of ['AI Tools', 'Terminal']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }
  });
});

describe('the course menu', () => {
  it('runs each action, and offers a backup of this project only', async () => {
    const user = userEvent.setup();
    const run = jest.fn();
    const { rerender } = render(<Subject />);
    const choose = async (name: string, expected: string) => {
      const handlers = Object.entries({ ...actions, run });
      handlers.forEach(([, handler]) => handler.mockClear());
      await user.click(
        within(await openMenu()).getByRole('menuitem', { name }),
      );
      await waitFor(() =>
        expect(screen.queryByRole('menu')).not.toBeInTheDocument(),
      );
      const called = handlers.flatMap(([key, handler]) =>
        handler.mock.calls.map(() => key),
      );
      expect(called).toEqual([expected]);
    };
    await choose('Recent projects', 'onRecentProjects');
    await choose('Project settings', 'onProjectSettings');
    await choose('Close project', 'onCloseProject');
    await choose('Delete project…', 'onDeleteProject');

    rerender(
      <Subject backupAction={{ projectId: 'another', available: true, run }} />,
    );
    expect(
      within(await openMenu()).queryByText('Download backup'),
    ).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('menu')).not.toBeInTheDocument(),
    );

    rerender(
      <Subject
        backupAction={{ projectId: 'project-1', available: true, run }}
      />,
    );
    await choose('Download backup', 'run');
  });

  it.each([
    ['header', true],
    ['compact bar', false],
  ])(
    'cannot delete a read-only project from the %s, and still closes it',
    async (_name, headerVisible) => {
      render(
        <Subject
          options={{ desktop: false, headerVisible }}
          save={{ status: { kind: 'read-only' }, actions: {} }}
        />,
      );
      const remove = within(await openMenu()).getByRole('menuitem', {
        name: 'Delete project…',
      });
      expect(remove).toHaveAttribute('aria-disabled', 'true');
      await press(remove);
      expect(actions.onDeleteProject).not.toHaveBeenCalled();

      await userEvent.keyboard('{End}');
      expect(
        screen.getByRole('menuitem', { name: 'Close project' }),
      ).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(actions.onCloseProject).toHaveBeenCalledTimes(1);
      expect(actions.onDeleteProject).not.toHaveBeenCalled();
    },
  );

  it('leaves only the way out and Settings while the project opens', async () => {
    mockMedia(narrowWindow);
    render(<Subject openingStep="Reading…" />);
    const menu = await openMenu();
    const usable = Array.from(
      menu.querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])'),
    ).map((item) => item.textContent);
    expect(usable).toEqual(['Recent projects', 'Settings']);
  });
});

describe('the actions that the host gets from the editor', () => {
  const closed: CloseProjectResult = { closed: true };
  const risky: CloseRisk = { safe: false, what: 'Slide 2 is not saved.' };

  type SessionProps = Partial<FrameProps> & {
    /** Reads what the host holds as soon as the frame is on screen. */
    onLayout?: () => void;
  };

  function setUp(
    { frameKey, ...first }: SessionProps & { frameKey?: string } = {},
    wrapper?: typeof StrictMode,
  ) {
    const given: (EditorActions | null)[] = [];
    function Session({ onLayout, ...props }: SessionProps) {
      const host = useFixtureHost({ desktop: true });
      useLayoutEffect(() => {
        onLayout?.();
      });
      return (
        <FixtureFrame
          {...props}
          host={{
            ...host,
            // A new callback on every render must not start a loop.
            onEditorActionsChange: (next) => given.push(next),
          }}
        />
      );
    }
    const view = render(<Session key={frameKey} {...first} />, { wrapper });
    return {
      given,
      latest: () => given[given.length - 1],
      update: ({
        frameKey: key,
        ...props
      }: SessionProps & { frameKey?: string }) =>
        view.rerender(<Session key={key} {...props} />),
      unmount: view.unmount,
    };
  }

  async function expectExpired(
    held: EditorActions | null,
    handlers: { closeProject: jest.Mock; run: jest.Mock },
  ) {
    handlers.closeProject.mockClear();
    handlers.run.mockClear();
    held?.backupAction?.run();
    expect(handlers.run).not.toHaveBeenCalled();
    await expect(held?.closeProject()).resolves.toMatchObject({
      closed: false,
    });
    expect(handlers.closeProject).not.toHaveBeenCalled();
    // The fixture answers that closing is safe, which must not come from here.
    expect(held?.closeRisk()).toMatchObject({ safe: false });
  }

  it('come once per project, call the newest handlers, and end with null', async () => {
    const before = jest.fn(async () => closed);
    const after = jest.fn(async () => closed);
    const { given, latest, update, unmount } = setUp({ closeProject: before });
    expect(given).toHaveLength(1);
    const held = latest();
    expect(held?.backupAction).toBeNull();
    expect(held?.closeRisk()).toEqual({ safe: true });

    update({ closeProject: after, closeRisk: () => risky });
    expect(given).toHaveLength(1);
    await expect(held?.closeProject()).resolves.toEqual(closed);
    expect(before).not.toHaveBeenCalled();
    expect(after).toHaveBeenCalledTimes(1);
    expect(held?.closeRisk()).toEqual(risky);

    unmount();
    expect(given).toHaveLength(2);
    expect(latest()).toBeNull();
  });

  it('hold a backup of the open project only', () => {
    const run = jest.fn();
    const { latest, update } = setUp({
      backupAction: { projectId: 'another', available: true, run },
    });
    expect(latest()?.backupAction).toBeNull();

    update({ backupAction: { projectId: 'project-1', available: false, run } });
    expect(latest()?.backupAction).toMatchObject({
      projectId: 'project-1',
      available: false,
    });
    update({ backupAction: { projectId: 'project-1', available: true, run } });
    expect(latest()?.backupAction?.available).toBe(true);
    latest()?.backupAction?.run();
    expect(run).toHaveBeenCalledTimes(1);
  });

  function sharedHandlers() {
    const run = jest.fn();
    const closeProject = jest.fn(async () => closed);
    const open = (projectId: string) => ({
      projectId,
      closeProject,
      backupAction: { projectId, available: true, run },
    });
    return { run, closeProject, open };
  }

  it('expire when another project opens, even if the first one opens again', async () => {
    const { open, ...handlers } = sharedHandlers();
    const { latest, update } = setUp(open('project-1'));
    const held = latest();
    update(open('project-2'));
    await expectExpired(held, handlers);
    update(open('project-1'));
    await expectExpired(held, handlers);

    await expect(latest()?.closeProject()).resolves.toEqual(closed);
    expect(latest()?.closeRisk()).toEqual({ safe: true });
  });

  it('expire with the frame, also when a new frame takes its place', async () => {
    const { open, ...handlers } = sharedHandlers();
    const { latest, update, unmount } = setUp({
      frameKey: 'first',
      ...open('project-1'),
    });
    const first = latest();
    update({ frameKey: 'second', ...open('project-1') });
    const second = latest();
    await expectExpired(first, handlers);
    expect(second?.closeRisk()).toEqual({ safe: true });

    unmount();
    await expectExpired(second, handlers);
  });

  it('know of a new risk as soon as the frame shows it', () => {
    const { latest, update } = setUp();
    const held = latest();
    const seen: (CloseRisk | undefined)[] = [];
    update({
      closeRisk: () => risky,
      onLayout: () => seen.push(held?.closeRisk()),
    });
    expect(seen).toEqual([risky]);
  });

  it('work after a strict remount, and expire after it', async () => {
    const { open, ...handlers } = sharedHandlers();
    const { given, latest, unmount } = setUp(open('project-1'), StrictMode);
    const held = latest();
    expect(held?.closeRisk()).toEqual({ safe: true });
    await expect(held?.closeProject()).resolves.toEqual(closed);
    held?.backupAction?.run();
    expect(handlers.run).toHaveBeenCalledTimes(1);

    unmount();
    expect(given[given.length - 1]).toBeNull();
    await expectExpired(held, handlers);
  });

  it('back up only while the project can be backed up', () => {
    const run = jest.fn();
    const { latest, update } = setUp({
      backupAction: { projectId: 'project-1', available: true, run },
    });
    const held = latest();
    update({ backupAction: { projectId: 'project-1', available: false, run } });
    held?.backupAction?.run();
    update({ backupAction: { projectId: 'another', available: true, run } });
    held?.backupAction?.run();
    update({ backupAction: null });
    held?.backupAction?.run();
    // The descriptor of the first project stays while the second one opens.
    update({
      projectId: 'project-2',
      backupAction: { projectId: 'project-1', available: true, run },
    });
    held?.backupAction?.run();
    expect(run).not.toHaveBeenCalled();
  });

  it('reach a listener that comes later, and are taken back when it leaves', () => {
    const calls: [string, EditorActions | null][] = [];
    const listener = (name: string) => (next: EditorActions | null) =>
      calls.push([name, next]);
    const live = expect.objectContaining({ backupAction: null });
    const { rerender, unmount } = render(<Subject />);
    const show = (name?: string) =>
      rerender(
        <Subject onEditorActionsChange={name ? listener(name) : undefined} />,
      );

    show('first');
    expect(calls).toEqual([['first', live]]);
    show('first, new function');
    expect(calls).toHaveLength(1);
    show();
    expect(calls.slice(1)).toEqual([['first, new function', null]]);
    show('second');
    expect(calls.slice(2)).toEqual([['second', live]]);
    unmount();
    expect(calls.slice(3)).toEqual([['second', null]]);
  });

  it('are not needed by the frame', async () => {
    const run = jest.fn();
    const frame = (projectId: string) => (
      <Subject
        projectId={projectId}
        backupAction={{ projectId, available: true, run }}
      />
    );
    const { rerender, unmount } = render(frame('project-1'));
    rerender(frame('project-2'));
    await press(
      within(await openMenu()).getByRole('menuitem', {
        name: 'Download backup',
      }),
    );
    expect(run).toHaveBeenCalledTimes(1);
    expect(() => unmount()).not.toThrow();
  });
});

describe('a move that was refused', () => {
  it('says why at its control, keeps the view, and returns focus after Stay', async () => {
    const user = userEvent.setup();
    const onDownloadLatestEdits = jest.fn();
    function Session() {
      const [failure, setFailure] = useState<ActionFailure>();
      return (
        <Subject
          failure={failure}
          onShowTool={() =>
            setFailure({
              at: 'files',
              message: 'Some changes could not be saved yet.',
              onStay: () => setFailure(undefined),
              onDownloadLatestEdits,
            })
          }
        />
      );
    }
    render(<Session />);
    const files = screen.getByRole('button', { name: 'Project Files' });
    await press(files);
    const notice = await screen.findByRole('alertdialog', {
      name: 'Some changes could not be saved yet.',
    });
    expect(notice).toContainElement(document.activeElement as HTMLElement);
    await user.click(
      within(notice).getByRole('button', { name: 'Download my latest edits' }),
    );
    expect(onDownloadLatestEdits).toHaveBeenCalledTimes(1);
    await user.click(within(notice).getByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(files).toHaveFocus());
    expect(
      screen.getByRole('heading', { name: 'Course outline' }),
    ).toBeInTheDocument();
  });
});

describe('the header', () => {
  it('names the project, its place and its save state', async () => {
    render(
      <Subject
        project={projects.browser}
        save={{
          status: { kind: 'saved', notCommitted: true, notPushed: true },
          actions: {},
        }}
      />,
    );
    expect(
      screen.getByRole('button', {
        name: 'Kept only in this browser · Backup requested 3 days ago',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Saved · Not committed · Not pushed. Save options',
      }),
    ).toBeInTheDocument();
    expect(document.title).toBe('Network foundations · RapidCMI5');
  });

  it('offers only the save actions it was given', async () => {
    const onRetry = jest.fn();
    render(
      <Subject
        project={projects.desktop}
        save={{
          status: { kind: 'failed' },
          detail: 'The disk is full.',
          actions: { onRetry },
        }}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: "Couldn't save. Save options" }),
    );
    const popover = await screen.findByRole('dialog', {
      name: "Couldn't save",
    });
    expect(popover).toHaveTextContent('The disk is full.');
    expect(popover).toHaveTextContent(projects.desktop.destination.fullPath);
    expect(
      within(popover)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Retry']);
    await userEvent.click(within(popover).getByRole('button'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('gives way to a compact bar that keeps the exit, the menu and the save state', async () => {
    render(
      <Subject
        options={{ desktop: false, developerTools: true, headerVisible: false }}
        save={{ status: { kind: 'failed' }, actions: {} }}
      />,
    );
    expect(
      within(screen.getByRole('banner'))
        .getAllByRole('button')
        .map(
          (button) => button.getAttribute('aria-label') ?? button.textContent,
        ),
    ).toEqual([
      'Recent projects',
      'Course menu, Network foundations',
      "Couldn't save. Save options",
    ]);
    await userEvent.click(
      screen.getByRole('button', { name: 'Recent projects' }),
    );
    expect(actions.onRecentProjects).toHaveBeenCalledTimes(1);
  });
});

it('moves focus into the editor from the skip link, which comes first', async () => {
  const user = userEvent.setup();
  render(<Subject />);
  await user.tab();
  expect(screen.getByRole('link', { name: 'Skip to editor' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('region', { name: 'Editor' })).toHaveFocus();
});

it('tells the host about the project once per change, and that it closed', () => {
  const reported: (string | undefined)[] = [];
  function Host() {
    const [, setProject] = useState<OpenProject | null>(null);
    // A new object and a new callback on every render must not start a loop.
    return (
      <Subject
        project={{ ...projects.folder }}
        onProjectChange={(project) => {
          reported.push(project?.name);
          setProject(project);
        }}
      />
    );
  }
  const { unmount } = render(<Host />);
  expect(reported).toEqual(['Network foundations']);
  unmount();
  expect(reported).toEqual(['Network foundations', undefined]);
});

it.each([
  ['browser', 'automatic'],
  ['folder', 'on-save'],
  ['desktop', 'on-save'],
] as const)(
  'tells the host how the project is saved: %s, %s',
  (kind, saving) => {
    const onProjectChange = jest.fn();
    render(
      <Subject project={projects[kind]} onProjectChange={onProjectChange} />,
    );
    expect(onProjectChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ saving }),
    );
  },
);

it('reports the open project again after a strict remount', () => {
  const onProjectChange = jest.fn();
  render(
    <StrictMode>
      <Subject onProjectChange={onProjectChange} />
    </StrictMode>,
  );
  expect(onProjectChange).toHaveBeenLastCalledWith(projects.folder);
});

function PanelControls() {
  const panels = useWorkspacePanels();
  if (!panels?.toolbar || !panels.headerActions) return null;
  const { focus, contents, properties } = panels;
  return (
    <>
      {createPortal(
        <button aria-pressed={focus.open} onClick={focus.toggle}>
          Focus
        </button>,
        panels.headerActions,
      )}
      {createPortal(
        <>
          <button aria-pressed={contents.open} onClick={contents.toggle}>
            Contents
          </button>
          <button aria-pressed={properties.open} onClick={properties.toggle}>
            Properties
          </button>
        </>,
        panels.toolbar,
      )}
    </>
  );
}

it('restores the outline and the selected side view after focus mode', async () => {
  render(
    <Subject>
      <PanelControls />
    </Subject>,
  );
  const toggle = within(screen.getByRole('banner')).getByRole('button', {
    name: 'Focus',
  });
  const contents = screen.getByRole('button', { name: 'Contents' });
  const properties = screen.getByRole('button', { name: 'Properties' });
  await press(properties);
  expect(properties).toHaveAttribute('aria-pressed', 'true');
  expect(contents).toHaveAttribute('aria-pressed', 'false');
  await press(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(properties).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByRole('toolbar', { name: 'Workspace tools' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Hide side panel' })).toBeNull();
  await press(toggle);
  expect(rail()).toBeVisible();
  expect(screen.getByRole('button', { name: 'Hide side panel' })).toBeVisible();
  expect(properties).toHaveAttribute('aria-pressed', 'true');
  await press(contents);
  expect(contents).toHaveAttribute('aria-pressed', 'true');
  expect(properties).toHaveAttribute('aria-pressed', 'false');
});
