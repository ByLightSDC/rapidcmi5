import { spawn } from 'child_process';
import { once } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setTimeout as pause } from 'timers/promises';
import { replaceFile } from './replace';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-held-'));

jest.mock('electron', () => ({ app: { getPath: () => mockUserData } }));

// Windows refuses to replace a file while another program has it open without
// sharing the right to delete it. The other program here is PowerShell, because
// Node always shares that right. Other systems have no such rule, so the cases
// run on Windows only.

/** Opens the file, says so, and keeps it open until the process is ended. */
const holdScript = `
  $ErrorActionPreference = 'Stop'
  $file = [IO.File]::Open($env:RC5_HELD_FILE, 'Open', 'Read', 'ReadWrite')
  [Console]::Out.WriteLine('held')
  Start-Sleep -Seconds 60
  $file.Close()
`;

const old = 'old text of the slide';
const next = 'the new and much longer text of the slide';

let folder: string;
let slide: string;
let letGo = () => Promise.resolve();

/** Has another program hold the slide, and says how to make it let go. */
async function hold(): Promise<() => Promise<void>> {
  const program = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', holdScript],
    {
      env: { ...process.env, RC5_HELD_FILE: slide },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let problem = '';
  program.stderr.on('data', (text) => (problem += text));
  const ended = once(program, 'close');
  await Promise.race([
    once(program.stdout, 'data'),
    ended.then(() => {
      throw new Error(`The slide was not held. ${problem}`);
    }),
  ]);
  return async () => {
    program.kill();
    await ended;
  };
}

const save = () => replaceFile(slide, next, { onDiskLimit: () => undefined });
const read = () => fs.readFileSync(slide, 'utf8');

(process.platform === 'win32' ? describe : describe.skip)(
  'a slide that another program holds open on Windows',
  () => {
    beforeEach(async () => {
      folder = fs.mkdtempSync(path.join(mockUserData, 'course-'));
      slide = path.join(folder, 'slide.md');
      fs.writeFileSync(slide, old);
      letGo = await hold();
    }, 30_000);

    afterEach(async () => {
      await letGo();
      expect(fs.readdirSync(folder)).toEqual(['slide.md']);
    });

    test('for less than five seconds is saved once the program lets go', async () => {
      const saving = save();

      expect(await Promise.race([saving, pause(3000, 'waits')])).toBe('waits');
      expect(read()).toBe(old);

      await letGo();
      await saving;
      expect(read()).toBe(next);
    }, 30_000);

    test('for more than five seconds keeps its text, and the author is told to close the program', async () => {
      const started = Date.now();

      await expect(save()).rejects.toMatchObject({
        name: 'ReplaceError',
        code: expect.stringMatching(/^(EBUSY|EPERM|EACCES)$/),
        message: expect.stringContaining(
          'It was not saved, and the file on the disk is as it was. Another program may have it open. Close it there and save again.',
        ),
      });
      expect(Date.now() - started).toBeGreaterThan(4900);
      expect(read()).toBe(old);

      await letGo();
      await save();
      expect(read()).toBe(next);
    }, 30_000);
  },
);

// A virus scanner can hold a new file for a moment, so the removal is tried again.
afterAll(() =>
  fs.rmSync(mockUserData, { recursive: true, force: true, maxRetries: 5 }),
);
