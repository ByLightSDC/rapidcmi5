import { ProductThemeProvider } from '@rapid-cmi5/ui';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  ago,
  browserEntry,
  createFixtureHost,
  desktopEntry,
  FixtureOptions,
  folderEntry,
  hour,
} from './fixtureHost';
import type { Prompt } from './projectHost';
import {
  ProjectsEnvironment,
  RecentProjects,
  RecentProjectsProps,
} from './RecentProjects';

const browser = {
  kind: 'browser',
  canPickFolder: true,
  storageAvailable: true,
  sitesExpire: false,
} satisfies ProjectsEnvironment;

async function renderScreen(
  options: FixtureOptions,
  props: Partial<RecentProjectsProps> = {},
  user = userEvent.setup(),
) {
  const host = createFixtureHost(options);
  const onOpened = jest.fn();
  const onNewProject = jest.fn();
  const view = render(
    <ProductThemeProvider preference="light">
      <RecentProjects
        host={host}
        environment={browser}
        onNewProject={onNewProject}
        onClone={jest.fn()}
        onOpenBackup={jest.fn()}
        onOpened={onOpened}
        desktopAppUrl="https://example.com/app"
        {...props}
      />
    </ProductThemeProvider>,
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('group', { name: 'Loading projects' }),
    ).toBeNull(),
  );
  return { user, host, onOpened, onNewProject, ...view };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const isOff = (name: string) =>
  button(name).hasAttribute('disabled') ||
  button(name).getAttribute('aria-disabled') === 'true';
const search = () =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Search projects' });
const openNames = () =>
  screen
    .getAllByRole('button', { name: /^Open (?!folder|backup)/ })
    .map((item) => item.getAttribute('aria-label'));

/** Keeps an answer of the host back until the test releases it. */
function hold() {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { released, release: () => release() };
}

const two: FixtureOptions = {
  recent: [
    folderEntry('Networks', { lastOpened: ago(hour) }),
    folderEntry('Security', { lastOpened: ago(2 * hour) }),
  ],
};

describe('the first look', () => {
  it('starts at the title and offers the actions and the tutorial on a first visit', async () => {
    await renderScreen({});
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 1, name: 'Recent projects' }),
    );
    expect(
      screen.getByText(
        'Start a blank project or open a sample to try the editor.',
      ),
    ).toBeTruthy();
    for (const name of ['New project', 'Open folder', 'Clone', 'Open backup']) {
      expect(isOff(name)).toBe(false);
    }
    expect(openNames()).toEqual(['Open RapidCMI5 tutorial']);
    expect(screen.queryByText(/A new project is empty/)).toBeNull();
    expect(screen.queryByText(/^Opened/)).toBeNull();
    expect(search().value).toBe('');
  });

  it('keeps the actions usable while the lists load', () => {
    render(
      <ProductThemeProvider preference="light">
        <RecentProjects
          host={createFixtureHost({ listProblems: { recent: 'hangs' } })}
          environment={browser}
          onNewProject={jest.fn()}
          onClone={jest.fn()}
          onOpenBackup={jest.fn()}
          onOpened={jest.fn()}
          desktopAppUrl="https://example.com/app"
        />
      </ProductThemeProvider>,
    );
    expect(
      screen.getByRole('group', { name: 'Loading projects' }),
    ).toBeTruthy();
    expect(isOff('New project')).toBe(false);
  });

  it('says that a list failed instead of showing a first visit', async () => {
    const { user, host } = await renderScreen({
      listProblems: { recent: 'fails', browser: 'fails' },
    });
    expect(screen.getByText(/Couldn't read your recent projects/)).toBeTruthy();
    expect(screen.queryByText(/Start a blank project/)).toBeNull();

    host.recent = async () => [folderEntry('Networks')];
    host.browserProjects = async () => [];
    await user.click(button('Try again'));
    expect(document.activeElement?.textContent).toBe('Recent projects');
    await waitFor(() => expect(button('Open Networks')).toBeTruthy());
    expect(screen.queryByText(/Couldn't read/)).toBeNull();
  });
});

describe('the keyboard', () => {
  it('searches with "/", opens the first match with Enter and clears with Escape', async () => {
    const { user, host, onOpened } = await renderScreen(two);
    await user.keyboard('/');
    expect(document.activeElement).toBe(search());
    expect(search().value).toBe('');

    await user.keyboard('sec');
    expect(openNames()).toEqual(['Open Security']);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('1 project shown'),
    );
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(host.calls).toEqual(['open folder:Security']);

    await user.keyboard('{Escape}');
    expect(search().value).toBe('');
    expect(openNames()).toHaveLength(3);
  });

  it.each([
    ['another match can be opened', ['denied', 'ready'] as const],
    ['it is the only match', ['denied'] as const],
  ])('tries the first match again with Enter when %s', async (_when, all) => {
    const { user, host } = await renderScreen({
      recent: all.map((access, index) =>
        folderEntry(`Course ${index}`, { access }),
      ),
    });
    await user.type(search(), 'course{Enter}');
    await waitFor(() => expect(host.calls).toEqual(['open folder:Course 0']));
  });

  it('skips what the browser cannot open on Enter', async () => {
    const { user, host } = await renderScreen(
      {
        recent: [folderEntry('Course 2')],
        browser: [browserEntry('Course 1', { pinned: true })],
      },
      { environment: { ...browser, storageAvailable: false } },
    );
    await user.type(search(), 'course{Enter}');
    await waitFor(() => expect(host.calls).toEqual(['open folder:Course 2']));
  });

  it('leaves a first match that is busy alone on Enter', async () => {
    const { user, host } = await renderScreen({
      ...two,
      onOpen: { Networks: { kind: 'hang' } },
    });
    await user.type(search(), '{Enter}{Enter}');
    expect(host.calls).toEqual(['open folder:Networks']);
  });

  it('opens nothing on Enter while the first match is being removed', async () => {
    const { user, host } = await renderScreen(two);
    host.forget = () => new Promise(() => undefined);
    await user.click(button('Project options for Networks'));
    await user.click(
      screen.getByRole('menuitem', { name: 'Remove from list' }),
    );
    await waitFor(() => expect(isOff('Open Networks')).toBe(true));
    await user.type(search(), '{Enter}');
    expect(host.calls).toEqual([]);
  });

  it('types "/" in the field and leaves it alone with a modifier or an open menu', async () => {
    const { user } = await renderScreen(two);
    const field = search();
    await user.keyboard('{Control>}/{/Control}');
    expect(document.activeElement).not.toBe(field);

    await user.click(button('Project options for Networks'));
    await user.keyboard('/');
    expect(document.activeElement).not.toBe(field);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    await user.type(search(), 'a/b');
    expect(search().value).toBe('a/b');
  });

  it('says when nothing matches and brings the list back', async () => {
    const { user } = await renderScreen(two);
    await user.type(search(), 'nothing');
    expect(
      screen.getByText('No matching projects', { selector: 'h2' }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'No matching projects',
      ),
    );
    await user.click(screen.getByText('Clear search'));
    expect(document.activeElement).toBe(search());
    expect(openNames()).toHaveLength(3);
  });

  it('shows the search shortcut and names the order control', async () => {
    await renderScreen(two);
    expect(screen.getByText('/')).toBeTruthy();
    expect(
      screen.getByRole('combobox', { name: 'Order projects' }),
    ).toBeTruthy();
  });

  it('walks the row menu with the arrows and gives focus back on Escape', async () => {
    const { user } = await renderScreen({
      recent: [folderEntry('Networks', { access: 'not-found' })],
    });
    const options = button('Project options for Networks');
    options.focus();
    await user.keyboard('{Enter}');
    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Locate folder…',
      'Remove from list',
    ]);
    expect(document.activeElement).toBe(items[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(options);
  });

  it('changes the order from the menu', async () => {
    const { user } = await renderScreen({
      recent: [
        folderEntry('Security', { lastOpened: ago(hour) }),
        folderEntry('Networks', { lastOpened: ago(2 * hour) }),
      ],
    });
    expect(openNames().slice(0, 2)).toEqual(['Open Security', 'Open Networks']);
    await user.click(screen.getByRole('combobox', { name: /Order/ }));
    await user.click(screen.getByRole('option', { name: 'Name A–Z' }));
    expect(openNames().slice(0, 2)).toEqual(['Open Networks', 'Open Security']);
  });
});

describe('opening', () => {
  it('opens once on a double click', async () => {
    const { user, host, onOpened } = await renderScreen(two);
    await user.dblClick(button('Open Networks'));
    await waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(host.calls).toEqual(['open folder:Networks']);
  });

  it('keeps the row that failed and moves focus to its reason', async () => {
    const { user, host } = await renderScreen({
      ...two,
      onOpen: {
        Networks: {
          kind: 'failed',
          error: { reason: 'unavailable', detail: 'the disk is busy' },
        },
      },
    });
    await user.click(button('Open Networks'));
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe(
        'This folder is unavailable: the disk is busy',
      ),
    );
    await user.click(button('Try again to open Networks'));
    await waitFor(() =>
      expect(host.calls).toEqual([
        'open folder:Networks',
        'open folder:Networks',
      ]),
    );
  });

  it.each(['Try again to open Networks', 'Locate folder… for Networks'])(
    'keeps focus on the row after "%s"',
    async (name) => {
      const access = name.startsWith('Try') ? 'denied' : 'not-found';
      const { user, host } = await renderScreen({
        recent: [folderEntry('Networks', { access })],
        onOpen: { Networks: { kind: 'cancelled' } },
      });
      await user.click(button(name));
      expect(document.activeElement?.tagName).toBe('LI');
      await waitFor(() => expect(isOff(name)).toBe(false));
      expect(host.calls).toHaveLength(1);
      expect(document.activeElement?.textContent).toContain('Networks');
    },
  );

  it.each([
    [{ reason: 'denied' } as const, 'permission was denied'],
    [
      { reason: 'other', detail: 'choose a folder inside RapidCMI5' } as const,
      'choose a folder inside RapidCMI5',
    ],
  ])(
    'keeps the repair of a missing project after a failed Locate, %j',
    async (error, reason) => {
      const { user, host } = await renderScreen(
        {
          recent: [desktopEntry('Moved', { access: 'not-found' })],
          onOpen: { Moved: { kind: 'failed', error } },
        },
        { environment: { kind: 'desktop' } },
      );
      await user.click(button('Locate folder… for Moved'));
      await waitFor(() =>
        expect(document.activeElement?.textContent).toBe(
          `Couldn't locate Moved: ${reason}`,
        ),
      );
      expect(screen.getByText(/^Not found/)).toBeTruthy();
      expect(button('Locate folder… for Moved')).toBeTruthy();
      expect(button('Remove from list: Moved')).toBeTruthy();

      await user.click(button('Try again to locate Moved'));
      await waitFor(() =>
        expect(host.calls).toEqual([
          'locate desktop:Moved',
          'locate desktop:Moved',
        ]),
      );
    },
  );

  it('shows a failed folder pick under its button', async () => {
    const onOpen: FixtureOptions['onOpen'] = {
      'pick-folder': {
        kind: 'failed',
        error: { reason: 'denied', folderName: 'Old courses' },
      },
    };
    const { user } = await renderScreen({ ...two, onOpen });
    await user.click(button('Open folder'));
    await waitFor(() =>
      expect(document.activeElement?.textContent).toContain(
        "Couldn't open Old courses: permission was denied",
      ),
    );
    // A second failure would move the focus to its message.
    onOpen['pick-folder'] = { kind: 'hang' };
    await user.click(button('Try again'));
    expect(document.activeElement).toBe(button(/^Open(ing…| folder)$/));
  });

  it('ties a failed folder pick to Open folder and puts Try again beside it', async () => {
    const onOpen: FixtureOptions['onOpen'] = {
      'pick-folder': { kind: 'failed', error: { reason: 'stalled' } },
    };
    const { user, host } = await renderScreen({ onOpen });
    await user.click(button('Open folder'));
    const message = await screen.findByText(
      "Couldn't open the folder: it did not answer in time",
    );
    const describedBy = button('Open folder').getAttribute('aria-describedby');
    expect(document.getElementById(describedBy ?? '')).toBe(message);
    const notice = screen.getByRole('group', {
      name: "Couldn't open the folder: it did not answer in time",
    });
    expect(document.activeElement).toBe(notice);
    expect(notice.contains(button('Try again'))).toBe(true);
    // A second failure would move the focus to its message.
    onOpen['pick-folder'] = { kind: 'hang' };
    await user.click(button('Try again'));
    expect(document.activeElement).toBe(button(/^Open(ing…| folder)$/));
    await waitFor(() =>
      expect(host.calls).toEqual(['open pick-folder', 'open pick-folder']),
    );
  });

  it('shows no credential from a picker, a row or a removal', async () => {
    const detail = 'https://ann:hidden@git.example.com/a.git refused';
    const failed = {
      kind: 'failed',
      error: { reason: 'other', detail },
    } as const;
    const { user } = await renderScreen({
      ...two,
      onOpen: { Networks: failed, 'pick-folder': failed },
      onRemove: { Security: { reason: 'other', detail } },
    });
    const shown = () =>
      screen.queryAllByText(/https:\/\/git\.example\.com\/a\.git refused/);
    await user.click(button('Open Networks'));
    await waitFor(() => expect(shown()).toHaveLength(1));
    await user.click(button('Open folder'));
    await waitFor(() => expect(shown()).toHaveLength(2));
    await user.click(button('Project options for Security'));
    await user.click(
      screen.getByRole('menuitem', { name: 'Remove from list' }),
    );
    await waitFor(() => expect(shown()).toHaveLength(3));
    expect(document.body.textContent).not.toContain('hidden');
  });

  it('asks about a legacy Git folder and returns focus to the row', async () => {
    const { user, host, onOpened } = await renderScreen({
      ...two,
      onOpen: {
        Networks: {
          kind: 'ask',
          prompt: { kind: 'compatibility', environment: 'browser' },
        },
      },
    });
    await user.click(button('Open Networks'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByText('Cancel'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(button('Open Networks'));
    expect(host.calls).toEqual(['open folder:Networks', 'answer cancel']);
    expect(onOpened).not.toHaveBeenCalled();
    await waitFor(() => expect(isOff('Open Networks')).toBe(false));
  });

  it.each<[Prompt, RegExp, string, string]>([
    [
      { kind: 'permission', folderName: 'Networks' },
      /read and save files in Networks/,
      'Allow access',
      'answer allow',
    ],
    [
      {
        kind: 'open-elsewhere',
        holder: { host: 'classroom-pc', lastSeen: '2026-01-02T10:00:00Z' },
      },
      /on classroom-pc, last seen .*2026/,
      'Open anyway',
      'answer open-anyway',
    ],
    [
      {
        kind: 'confirm-project',
        found: 'the project Basics',
        courses: ['Cables'],
      },
      /holds the project Basics/,
      'Use this folder',
      'answer confirm',
    ],
  ])('asks %j', async (prompt, text, confirm, call) => {
    const { user, host, onOpened } = await renderScreen({
      ...two,
      onOpen: { Networks: { kind: 'ask', prompt } },
    });
    await user.click(button('Open Networks'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(text)).toBeTruthy();
    if (prompt.kind === 'confirm-project') {
      expect(within(dialog).getByText('Cables')).toBeTruthy();
    }
    await user.click(within(dialog).getByText(confirm));
    await waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(host.calls).toContain(call);
  });

  it.each(['New project', 'Clone', 'Open backup'])(
    'ends an open that %s replaces and ignores its late answer',
    async (name) => {
      const chosen = jest.fn();
      const { user, host, onOpened } = await renderScreen(two, {
        onNewProject: chosen,
        onClone: chosen,
        onOpenBackup: chosen,
      });
      const { open, cancel } = host;
      const answer = hold();
      host.open = async (...call) => {
        await answer.released;
        return open(...call);
      };
      host.cancel = jest.fn(cancel);
      await user.click(button('Open Networks'));
      expect(isOff('Open Networks')).toBe(true);
      await user.click(button(name));
      expect(chosen).toHaveBeenCalledTimes(1);
      expect(host.cancel).toHaveBeenCalledTimes(1);
      expect(isOff('Open Networks')).toBe(false);

      await act(async () => answer.release());
      await waitFor(() => expect(host.calls).toContain('open folder:Networks'));
      await act(async () => undefined);
      expect(onOpened).not.toHaveBeenCalled();
    },
  );

  it('makes every other action wait while the tutorial is created', async () => {
    const { user } = await renderScreen({
      ...two,
      onOpen: { tutorial: { kind: 'hang' } },
    });
    await user.click(button('Open RapidCMI5 tutorial'));
    expect(screen.getByText('Opening…')).toBeTruthy();
    for (const name of [
      'New project',
      'Open folder',
      'Clone',
      'Open backup',
      'Open Networks',
      'Project options for Networks',
    ]) {
      expect(isOff(name)).toBe(true);
    }
  });
});

describe('removing', () => {
  it('moves focus to the next row, and to New project after the last one', async () => {
    const { user, host } = await renderScreen({
      ...two,
      browser: [browserEntry('My tutorial', { tutorial: true })],
    });
    const forget = async (name: string) => {
      await user.click(button(`Project options for ${name}`));
      await user.click(
        screen.getByRole('menuitem', { name: 'Remove from list' }),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: `Open ${name}` }),
        ).toBeNull(),
      );
    };
    await forget('Networks');
    expect(document.activeElement).toBe(button('Open Security'));
    await user.type(search(), 'security');
    await forget('Security');
    expect(document.activeElement).toBe(button('New project'));
    expect(host.calls).toEqual([
      'forget folder:Networks',
      'forget folder:Security',
    ]);
  });

  it.each([
    ['the only project', [], ['Open RapidCMI5 tutorial']],
    [
      'the only match',
      [folderEntry('Security')],
      ['Open Security', 'Open RapidCMI5 tutorial'],
    ],
  ])(
    'clears the search when %s is removed',
    async (_what, others, expected) => {
      const { user } = await renderScreen({
        recent: [folderEntry('Moved', { access: 'not-found' }), ...others],
      });
      await user.type(search(), 'moved');
      await user.click(button('Remove from list: Moved'));
      await waitFor(() => expect(openNames()).toEqual(expected));
      expect(document.activeElement).toBe(button('New project'));
      expect(screen.queryByDisplayValue('moved')).toBeNull();
    },
  );

  it('shows the tutorial after the last project left during another search', async () => {
    const { user, host } = await renderScreen({
      recent: [folderEntry('Networks')],
    });
    const { forget } = host;
    const answer = hold();
    host.forget = async (...call) => {
      await answer.released;
      return forget(...call);
    };
    await user.click(button('Project options for Networks'));
    await user.click(
      screen.getByRole('menuitem', { name: 'Remove from list' }),
    );
    await waitFor(() => expect(isOff('Open Networks')).toBe(true));
    await user.type(search(), 'nothing');
    await act(async () => answer.release());
    await waitFor(() =>
      expect(openNames()).toEqual(['Open RapidCMI5 tutorial']),
    );
  });

  it('leaves focus where the author went while a removal ran', async () => {
    const { user, host } = await renderScreen(two);
    const { forget } = host;
    const answer = hold();
    host.forget = async (...call) => {
      await answer.released;
      return forget(...call);
    };
    await user.click(button('Project options for Networks'));
    await user.click(
      screen.getByRole('menuitem', { name: 'Remove from list' }),
    );
    await waitFor(() => expect(isOff('Open Networks')).toBe(true));
    await user.type(search(), 's');
    await act(async () => answer.release());
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Networks removed'),
    );
    expect(document.activeElement).toBe(search());
  });

  it('keeps the question about one project when the removal of another ends', async () => {
    const { user, host } = await renderScreen({
      browser: [
        browserEntry('Damaged', { access: 'unreadable' }),
        browserEntry('Unfinished', { access: 'incomplete' }),
      ],
    });
    const { removeClosed } = host;
    if (!removeClosed) throw new Error('The fixture offers no removal');
    const answer = hold();
    host.removeClosed = async (...call) => {
      await answer.released;
      return removeClosed(...call);
    };
    await user.click(button('Remove from this browser… Damaged'));
    await user.type(
      within(await screen.findByRole('dialog')).getByRole('textbox'),
      'Damaged{Enter}{Escape}',
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(button('Remove from this browser… Unfinished'));
    await act(async () => answer.release());
    await waitFor(() => expect(screen.queryByText('Damaged')).toBeNull());
    expect(
      within(screen.getByRole('dialog')).getByText(/^Unfinished, with/),
    ).toBeTruthy();
  });

  it('asks for the name before a damaged browser project is removed', async () => {
    const { user, host } = await renderScreen({
      browser: [browserEntry('Damaged', { access: 'unreadable' })],
    });
    await user.click(button('Project options for Damaged'));
    await user.click(
      screen.getByRole('menuitem', { name: 'Remove from this browser…' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Git history/)).toBeTruthy();
    expect(within(dialog).getByText('Delete').closest('button')?.disabled).toBe(
      true,
    );
    await user.type(within(dialog).getByRole('textbox'), 'Damaged');
    await user.click(within(dialog).getByText('Delete'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(host.calls).toEqual(['remove browser:Damaged as Damaged']);
    expect(screen.queryByText('Damaged')).toBeNull();
  });

  it('keeps the dialog open with the reason when the removal is refused', async () => {
    const { user } = await renderScreen({
      browser: [browserEntry('Damaged', { access: 'unreadable' })],
      onRemove: {
        Damaged: {
          reason: 'open-elsewhere',
          detail: 'close RapidCMI5 in the other tab first',
        },
      },
    });
    await user.click(button(/^Remove from this browser…/));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'Damaged');
    await user.click(within(dialog).getByText('Delete'));
    expect(
      await within(dialog).findByText(/close RapidCMI5 in the other tab first/),
    ).toBeTruthy();
  });
});

describe('another host', () => {
  it('starts again without what the previous host still did', async () => {
    const screenOf = (host: ReturnType<typeof createFixtureHost>) => (
      <ProductThemeProvider preference="light">
        <RecentProjects
          host={host}
          environment={browser}
          onNewProject={jest.fn()}
          onClone={jest.fn()}
          onOpenBackup={jest.fn()}
          onOpened={jest.fn()}
          desktopAppUrl="https://example.com/app"
        />
      </ProductThemeProvider>
    );
    const user = userEvent.setup();
    const before = createFixtureHost({
      ...two,
      onOpen: { tutorial: { kind: 'hang' } },
    });
    const { forget } = before;
    const answer = hold();
    before.forget = async (...call) => {
      await answer.released;
      return forget(...call);
    };
    const { rerender } = render(screenOf(before));
    await user.click(
      await screen.findByLabelText('Project options for Networks'),
    );
    await user.click(
      screen.getByRole('menuitem', { name: 'Remove from list' }),
    );
    await waitFor(() => expect(isOff('Open Networks')).toBe(true));
    await user.click(button('Open RapidCMI5 tutorial'));
    expect(isOff('New project')).toBe(true);

    rerender(screenOf(createFixtureHost(two)));
    await waitFor(() => expect(isOff('Open Networks')).toBe(false));
    expect(isOff('New project')).toBe(false);
    expect(before.calls).toContainEqual(expect.stringMatching(/^cancel /));

    await act(async () => answer.release());
    await waitFor(() =>
      expect(before.calls).toContain('forget folder:Networks'),
    );
    await act(async () => undefined);
    expect(button('Open Networks')).toBeTruthy();
    expect(screen.getByRole('status').textContent).not.toContain('removed');
  });
});

describe('what a row offers', () => {
  const menuOf = async (
    user: ReturnType<typeof userEvent.setup>,
    name: string,
  ) => {
    await user.click(button(`Project options for ${name}`));
    const labels = screen
      .getAllByRole('menuitem')
      .map((item) => item.textContent);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    return labels;
  };

  it('hides backup and removal until the app passes them in', async () => {
    await renderScreen({
      browser: [
        browserEntry('Onboarding'),
        browserEntry('Damaged', { access: 'unreadable' }),
      ],
      withoutRemoveClosed: true,
    });
    expect(
      screen.queryByRole('button', { name: /Project options/ }),
    ).toBeNull();
    expect(screen.queryByText(/Remove from this browser/)).toBeNull();
    expect(screen.queryByText(/Download backup/)).toBeNull();
  });

  it('offers a backup only of a project that can be read', async () => {
    const onDownloadBackup = jest.fn();
    const { user } = await renderScreen(
      {
        browser: [
          browserEntry('Onboarding'),
          browserEntry('Held', { access: 'open-elsewhere' }),
        ],
      },
      { onDownloadBackup },
    );
    expect(await menuOf(user, 'Onboarding')).toEqual(['Download backup']);
    expect(
      screen.queryByRole('button', { name: 'Project options for Held' }),
    ).toBeNull();
  });

  it('opens and backs up the chosen one of two browser projects with the same name', async () => {
    const onDownloadBackup = jest.fn();
    const { user, onOpened } = await renderScreen(
      {
        browser: [
          browserEntry('Networks', { id: 'first', lastOpened: ago(hour) }),
          browserEntry('Networks', { id: 'second' }),
        ],
      },
      { onDownloadBackup },
    );
    await user.click(
      screen.getAllByRole('button', {
        name: 'Project options for Networks',
      })[1],
    );
    await user.click(screen.getByRole('menuitem', { name: 'Download backup' }));
    await waitFor(() =>
      expect(onDownloadBackup).toHaveBeenCalledWith(
        expect.objectContaining({
          ref: { kind: 'browser', projectId: 'second' },
        }),
      ),
    );
    await user.click(
      screen.getAllByRole('button', { name: 'Open Networks' })[1],
    );
    await waitFor(() =>
      expect(onOpened).toHaveBeenCalledWith(
        expect.objectContaining({ projectId: 'second' }),
      ),
    );
  });

  it.each([
    ['ready', false],
    ['needs-permission', false],
    ['unreadable', false],
    ['denied', true],
    ['unavailable', true],
    ['stalled', true],
    ['not-found', true],
  ] as const)(
    'offers another folder only for a folder with a problem, %s',
    async (access, isOffered) => {
      const { user } = await renderScreen({
        recent: [folderEntry('Networks', { access })],
      });
      expect(await menuOf(user, 'Networks')).toEqual([
        ...(isOffered ? ['Locate folder…'] : []),
        'Remove from list',
      ]);
    },
  );

  it('says in its text what deletes a project of the browser', async () => {
    await renderScreen({});
    const described = button('Open RapidCMI5 tutorial')
      .getAttribute('aria-describedby')
      ?.split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ');
    expect(described).toContain('Kept only in this browser');
    expect(described).toContain('Preview a lab and a quiz');
    expect(screen.getByText('What to try')).toBeTruthy();
    expect(
      screen.getByText('Kept only in this browser').closest('.MuiChip-root'),
    ).toBeNull();
    expect(screen.getByText('Clearing site data deletes it.')).toBeTruthy();
    expect(described).toContain('Clearing site data deletes it.');
    // The app has no backup to download yet.
    expect(document.body.innerHTML).not.toMatch(/backup to keep/i);
  });

  it('removes a desktop project from the list only when it was not found', async () => {
    const { user } = await renderScreen(
      {
        desktop: [desktopEntry('Networks')],
        recent: [desktopEntry('Moved', { access: 'not-found' })],
      },
      { environment: { kind: 'desktop' } },
    );
    expect(
      screen.queryByRole('button', { name: 'Project options for Networks' }),
    ).toBeNull();
    expect(await menuOf(user, 'Moved')).toEqual([
      'Locate folder…',
      'Remove from list',
    ]);
    expect(screen.getByText(/its drive may not be connected/)).toBeTruthy();
  });

  it('describes projects of the same name by what differs, without credentials', async () => {
    await renderScreen({
      recent: [
        folderEntry('Networks', {
          remoteUrl: 'https://ann:hidden@git.example.com/a.git',
        }),
        folderEntry('networks ', {
          remoteUrl: 'https://git.example.com/b.git',
        }),
      ],
    });
    const describedBy = screen
      .getAllByRole('button', { name: /^Open networks/i })
      .map((item) =>
        (item.getAttribute('aria-describedby') ?? '')
          .split(' ')
          .map((id) => document.getElementById(id)?.textContent)
          .join(' '),
      );
    expect(describedBy[0]).toContain('https://git.example.com/a.git');
    expect(describedBy[1]).toContain('https://git.example.com/b.git');
    expect(document.body.textContent).not.toContain('hidden');
  });
});

describe('what the browser cannot do', () => {
  it('keeps every other action without a folder picker', async () => {
    await renderScreen(two, {
      environment: { ...browser, canPickFolder: false },
    });
    expect(isOff('Open folder')).toBe(true);
    expect(screen.getByText('Needs Chrome or Edge on a computer')).toBeTruthy();
    for (const name of ['New project', 'Clone', 'Open backup']) {
      expect(isOff(name)).toBe(false);
    }
  });

  it('asks for no other folder without a folder picker, and opens the saved one', async () => {
    const { user } = await renderScreen(
      { ...two, onOpen: notFound },
      { environment: { ...browser, canPickFolder: false } },
    );
    await user.click(button('Open Networks'));
    expect(await screen.findByText(/^Not found/)).toBeTruthy();
    expect(button('Try again to open Networks')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Locate/ })).toBeNull();
    await user.click(button('Project options for Networks'));
    expect(screen.queryByRole('menuitem', { name: /^Locate/ })).toBeNull();
  });

  it('turns browser projects off without browser storage', async () => {
    await renderScreen(
      { ...two, browser: [browserEntry('Onboarding')] },
      { environment: { ...browser, storageAvailable: false } },
    );
    expect(screen.getByText('Browser storage is unavailable.')).toBeTruthy();
    expect(isOff('Open Onboarding')).toBe(true);
    expect(isOff('Open Networks')).toBe(false);
  });

  it('leads to the desktop app when nothing can be saved', async () => {
    await renderScreen(
      { listProblems: { browser: 'fails' } },
      {
        environment: {
          ...browser,
          storageAvailable: false,
          canPickFolder: false,
        },
      },
    );
    expect(
      screen
        .getByRole('link', { name: 'Get the desktop app' })
        .getAttribute('href'),
    ).toBe('https://example.com/app');
    expect(isOff('New project')).toBe(true);
  });

  it('warns about a full storage and backs up the project the author picks', async () => {
    const onDownloadBackup = jest.fn();
    const { user } = await renderScreen(
      {
        browser: [browserEntry('Onboarding'), browserEntry('Ideas')],
        health: { persisted: false, level: 'warn' },
      },
      { onDownloadBackup },
    );
    const warning = await screen.findByText(/storage is almost full/);
    expect(warning).toBeTruthy();
    await user.click(button('Download backup'));
    await user.click(screen.getByRole('menuitem', { name: 'Ideas' }));
    expect(onDownloadBackup).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Ideas' }),
    );
  });
});

const notFound: FixtureOptions['onOpen'] = {
  Networks: { kind: 'failed', error: { reason: 'not-found' } },
};

describe('what the app leaves out', () => {
  const desktop = { kind: 'desktop' } as const;

  it('shows no Open backup without its action', async () => {
    await renderScreen(two, { onOpenBackup: undefined });
    expect(button('Clone')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open backup' })).toBeNull();
  });

  it('offers no tutorial when the app has none', async () => {
    await renderScreen({}, { offerTutorial: false });
    expect(screen.queryByRole('button', { name: /tutorial/ })).toBeNull();
    expect(screen.queryByText('Sample project')).toBeNull();
    expect(screen.queryByText(/tutorial/)).toBeNull();
    expect(button('New project')).toBeTruthy();
  });

  it('offers Try again and Locate folder after a folder was not found', async () => {
    const { user } = await renderScreen({ ...two, onOpen: notFound });
    await user.click(button('Open Networks'));
    expect(await screen.findByText(/^Not found/)).toBeTruthy();
    expect(button('Try again to open Networks')).toBeTruthy();
    expect(button('Locate folder… for Networks')).toBeTruthy();
    expect(button('Remove from list: Networks')).toBeTruthy();
  });

  it('offers no Locate folder when the app cannot locate one', async () => {
    const { user, host } = await renderScreen(
      { recent: [desktopEntry('Networks')], onOpen: notFound },
      { environment: desktop, canLocate: false },
    );
    await user.click(button('Open Networks'));
    expect(await screen.findByText(/^Not found/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Locate/ })).toBeNull();
    await user.click(button('Project options for Networks'));
    expect(screen.queryByRole('menuitem', { name: /^Locate/ })).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    await user.click(button('Try again to open Networks'));
    await waitFor(() =>
      expect(host.calls).toEqual([
        'open desktop:Networks',
        'open desktop:Networks',
      ]),
    );
  });

  it('turns New project and Clone off without a folder picker when they need one', async () => {
    await renderScreen(two, {
      environment: { ...browser, canPickFolder: false },
      newProjectNeedsFolder: true,
    });
    for (const name of ['New project', 'Clone', 'Open folder']) {
      expect(isOff(name)).toBe(true);
    }
    expect(screen.getByText('Needs Chrome or Edge on a computer')).toBeTruthy();
    expect(isOff('Open RapidCMI5 tutorial')).toBe(false);
    expect(screen.queryByText(/can't save projects/)).toBeNull();
  });

  it.each([
    [true, 'Try the tutorial'],
    [false, 'No projects yet'],
  ])(
    'offers no new project on a first visit that cannot make one, tutorial: %p',
    async (offerTutorial, text) => {
      await renderScreen(
        {},
        {
          environment: { ...browser, canPickFolder: false },
          newProjectNeedsFolder: true,
          offerTutorial,
        },
      );
      expect(isOff('New project')).toBe(true);
      expect(screen.queryByText(/start a new|create your first/i)).toBeNull();
      expect(
        screen.getByText(text, { ignore: '[role="status"]' }),
      ).toBeTruthy();
      await waitFor(() =>
        expect(screen.getByRole('status').textContent).toBe(text),
      );
    },
  );

  it('leaves New project and Clone on when a folder can be picked', async () => {
    await renderScreen(two, { newProjectNeedsFolder: true });
    expect(isOff('New project')).toBe(false);
    expect(isOff('Clone')).toBe(false);
  });

  it('removes a desktop project that only the shortcuts list, and says that its folder stays', async () => {
    const { user, host } = await renderScreen(
      { recent: [desktopEntry('Networks')] },
      { environment: desktop },
    );
    await user.click(button('Project options for Networks'));
    const item = screen.getByRole('menuitem', { name: /^Remove from list/ });
    expect(item.textContent).toContain('The project folder stays');
    expect(screen.queryByRole('menuitem', { name: /^Locate/ })).toBeNull();
    await user.click(item);
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Open Networks' }),
      ).toBeNull(),
    );
    expect(host.calls).toEqual(['forget desktop:Networks']);
  });

  it('is a section of the page and leaves the main landmark to the app', async () => {
    await renderScreen(two);
    expect(screen.queryByRole('main')).toBeNull();
    expect(
      screen.getByRole('region', { name: 'Recent projects' }),
    ).toBeTruthy();
  });
});

describe('when an open cannot be stopped', () => {
  // These interactions happen before the delayed loading dialog takes focus.
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const stillOpening =
    'Another project is still being opened. Try again when that has ended.';
  /** The sentence on the screen, and not the copy for screen readers. */
  const notice = () =>
    screen.queryByText(stillOpening, { ignore: '[role="status"]' });
  const held = async (
    props: Partial<RecentProjectsProps> = {},
    onOpen?: FixtureOptions['onOpen'],
    recent = two.recent,
  ) => {
    const view = await renderScreen(
      { recent, onOpen },
      { whileOpening: 'refuse', ...props },
      userEvent.setup({ advanceTimers: jest.advanceTimersByTime }),
    );
    const { open } = view.host;
    const answer = hold();
    view.host.open = async (...call) => {
      const outcome = await open(...call);
      await answer.released;
      return outcome;
    };
    await view.user.click(button('Open Networks'));
    return { ...view, release: answer.release };
  };

  it('goes on with the first project and says so on the second', async () => {
    const { user, host, onOpened, release } = await held();
    await user.click(button('Open Security'));
    expect(notice()).toBeTruthy();
    expect(screen.getByText('Opening…')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(stillOpening),
    );
    expect(host.calls).toEqual(['open folder:Networks']);

    await act(async () => release());
    await waitFor(() =>
      expect(onOpened).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Networks' }),
      ),
    );
    expect(host.calls).toEqual(['open folder:Networks']);
    expect(notice()).toBeNull();
    await act(async () => {
      await user.click(button('Open Security'));
    });
    await waitFor(() =>
      expect(onOpened).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Security' }),
      ),
    );
    expect(host.calls).toContain('open folder:Security');
  });

  describe('and fails while a search hides its row', () => {
    const reason = "Couldn't open Networks: it was not found";
    const failed = () =>
      screen.queryByText(reason, { ignore: '[role="status"]' });
    const failHidden = async (typed = 'security{Enter}') => {
      const view = await held({}, notFound);
      await view.user.type(search(), typed);
      await act(async () => view.release());
      await waitFor(() => expect(failed()).toBeTruthy());
      return view;
    };

    it.each(['security{Enter}', 'nothing like it'])(
      'names the project and the reason above the results of "%s"',
      async (typed) => {
        const { host } = await failHidden(typed);
        expect(search().value).toBe(typed.replace('{Enter}', ''));
        expect(document.activeElement).toBe(search());
        await waitFor(() =>
          expect(screen.getByRole('status').textContent).toBe(reason),
        );
        expect(notice()).toBeNull();
        expect(screen.queryByRole('button', { name: 'Open Networks' })).toBe(
          null,
        );
        expect(host.calls).toEqual(['open folder:Networks']);
      },
    );

    it('leads to the row on request', async () => {
      const { user } = await failHidden();
      await user.click(button('Show Networks'));
      expect(search().value).toBe('');
      expect(failed()).toBeNull();
      expect(document.activeElement?.textContent).toMatch(/^Not found/);
    });

    it('leaves the message to the row once another search shows it', async () => {
      const { user } = await failHidden();
      await user.clear(search());
      expect(failed()).toBeNull();
      expect(screen.getByText(/^Not found/)).toBeTruthy();
      await user.type(search(), 'security');
      expect(failed()).toBeNull();
    });
  });

  it('says nothing when the same project is chosen again', async () => {
    const { user, host } = await held();
    await user.click(button('Open Networks'));
    expect(notice()).toBeNull();
    expect(host.calls).toEqual(['open folder:Networks']);
  });

  it.each([
    [
      'Enter in the search',
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.type(search(), 'security{Enter}'),
    ],
    [
      'Open folder',
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.click(button('Open folder')),
    ],
    [
      'the tutorial',
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.click(button('Open RapidCMI5 tutorial')),
    ],
    [
      'Locate folder',
      async (user: ReturnType<typeof userEvent.setup>) => {
        await user.click(button('Project options for Security'));
        await user.click(
          screen.getByRole('menuitem', { name: 'Locate folder…' }),
        );
      },
    ],
  ])('refuses %s meanwhile', async (_what, choose) => {
    const { user, host } = await held({}, undefined, [
      folderEntry('Networks', { lastOpened: ago(hour) }),
      folderEntry('Security', { access: 'denied' }),
    ]);
    await choose(user);
    await waitFor(() => expect(notice()).toBeTruthy());
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(stillOpening),
    );
    expect(host.calls).toEqual(['open folder:Networks']);
  });

  it('turns the other ways to start off until the open has ended', async () => {
    const { release } = await held();
    for (const name of ['New project', 'Clone', 'Open backup']) {
      expect(isOff(name)).toBe(true);
    }
    await act(async () => release());
    await waitFor(() => expect(isOff('New project')).toBe(false));
    expect(isOff('Clone')).toBe(false);
  });
});
