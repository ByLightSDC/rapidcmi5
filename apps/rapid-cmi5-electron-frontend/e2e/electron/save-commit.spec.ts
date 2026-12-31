import {
  saveCourse,
  chooseMoreTool,
  confirmSlideDeletion,
  showTool,
} from '../screens';
import { firstEditor } from '../../../rapid-cmi5-electron/e2e/first-editor';
import { test, expect, _electron as electron } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  createRepo,
  electronTestArgs,
  electronTestEnv,
  selectRecentRepo,
} from '../e2e-utils.';

// Another program stages files in the project while the app is open. Git itself
// then tells what a save stages, and what is still staged.

const project = 'save-commit';

const course = [
  'courseTitle: Field',
  'courseId: https://example.com/courses/field',
  "courseDescription: ''",
  'rc5Version: 0.0.1',
  'blocks:',
  '  - blockName: North',
  '    aus:',
  '      - auName: Map',
  '        dirPath: field/map',
  '        slides:',
  '          - slideTitle: Start',
  '            filepath: field/map/start.md',
  '',
].join('\n');

test('a save stages its slides and preserves what another program staged', async () => {
  test.setTimeout(120_000);
  const profile = test.info().outputPath('profile');
  const launch = () =>
    electron.launch({
      args: [`--user-data-dir=${profile}`, ...electronTestArgs()],
      env: electronTestEnv(),
    });
  let app = await launch();
  try {
    let window = await firstEditor(app);
    await window.waitForLoadState();
    await createRepo(window, project, 'work', 'Author', 'author@example.com');
    const dir = path.join(profile, 'RapidCMI5Test', 'localFileSystem', project);
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          ...['-c', 'user.name=Other', '-c', 'user.email=other@example.com'],
          ...args,
        ],
        { cwd: dir, encoding: 'utf8' },
      ).trimEnd();
    const lines = (text: string) => text.split('\n').filter(Boolean).sort();
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    write('field/RC5.yaml', course);
    write('field/map/start.md', 'Old text');
    for (const file of ['whole.md', 'part.md', 'plain.md']) write(file, 'Old');
    git('add', '--all');
    git('commit', '--quiet', '-m', 'Course');

    await window.reload();
    await selectRecentRepo(window, project);
    await showTool(window, 'design');
    let editor = window.getByRole('textbox', { name: 'editable markdown' });
    await expect(editor).toContainText('Old text');

    write('whole.md', 'Theirs');
    write('part.md', 'Theirs');
    write('field/extra.md', 'Theirs');
    git('add', 'whole.md', 'part.md', 'field/extra.md');
    write('part.md', 'Theirs and more');
    write('plain.md', 'Theirs');
    const theirs = [' M plain.md', 'A  field/extra.md', 'M  whole.md'];
    const after = [...theirs, 'MM part.md'].sort();

    const saveAndReadIndex = async () => {
      const before = git('rev-parse', 'HEAD');
      await saveCourse(window);
      await expect(window.getByRole('dialog')).toBeHidden();
      expect(git('rev-parse', 'HEAD')).toBe(before);
      expect(
        lines(git('status', '--porcelain')).filter((line) =>
          /extra|part|plain|whole/.test(line),
        ),
      ).toEqual(after);
      return lines(
        git(
          'diff',
          '--cached',
          '--name-status',
          '--no-renames',
          '--',
          'field/map',
          'field/RC5.yaml',
        ),
      );
    };
    // An earlier save has staged a slide, and the app was closed since then.
    await editor.click();
    await window.keyboard.press('ControlOrMeta+End');
    await window.keyboard.type(' and new text');
    await saveCourse(window);
    await expect(window.getByRole('dialog')).toBeHidden({ timeout: 20_000 });
    await expect
      .poll(() => git('diff', '--cached', '--name-only'))
      .toContain('field/map/start.md');
    await app.close();
    // An app that starts in test mode clears its projects, so this one waits
    // beside them until the app is up.
    const aside = path.join(profile, `${project}-aside`);
    fs.renameSync(dir, aside);
    app = await launch();
    window = await firstEditor(app);
    await window.waitForLoadState();
    await window.evaluate('fsApi.getRecentProjects()');
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.renameSync(aside, dir);
    await window.reload();
    await selectRecentRepo(window, project);
    await showTool(window, 'design');
    editor = window.getByRole('textbox', { name: 'editable markdown' });
    await expect(editor).toContainText('and new text');
    await chooseMoreTool(window, 'Add Slide');
    await expect(editor).not.toContainText('Old text');
    const edited = await saveAndReadIndex();

    expect(edited).toContain('M\tfield/map/start.md');
    const firstAdded = edited.filter((line) => line.startsWith('A\t'));
    expect(firstAdded).toEqual([
      expect.stringMatching(/^A\tfield\/map\/.*\.md$/),
    ]);
    expect(
      edited.filter((line) => /extra|part|plain|whole/.test(line)),
    ).toEqual([]);
    expect(git('show', ':field/map/start.md')).toContain('and new text');
    expect(git('show', ':part.md')).toBe('Theirs');

    // A new and a deleted slide are both staged, with the course file.
    await chooseMoreTool(window, 'Add Slide');
    await window
      .getByRole('treeitem', { name: /^Start / })
      .getByRole('button')
      .last()
      .click();
    await window
      .getByRole('menu')
      .getByRole('menuitem', { name: 'Delete Slide', exact: true })
      .click();
    await confirmSlideDeletion(window);
    await expect(window.getByRole('treeitem', { name: /^Start / })).toHaveCount(
      0,
    );
    const moved = await saveAndReadIndex();

    expect(moved).toContain('D\tfield/map/start.md');
    expect(moved).toContain('M\tfield/RC5.yaml');
    // The save before this one staged the first new slide.
    const added = moved.filter((line) => line.startsWith('A\t'));
    expect(added).toHaveLength(2);
    expect(added).toEqual(expect.arrayContaining(firstAdded));
    for (const line of added) expect(line).toMatch(/^A\tfield\/map\/.*\.md$/);

    // The files that were left out are still offered, in the state they had.
    await showTool(window, 'changes');
    for (const file of ['extra.md', 'part.md', 'plain.md', 'whole.md'])
      await expect(window.getByText(file).first()).toBeVisible();
    expect(git('fsck', '--no-dangling')).toBe('');
  } finally {
    await app.close();
  }
});
