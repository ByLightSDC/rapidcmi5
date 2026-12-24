import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer, setModal } from '@rapid-cmi5/ui';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChildProcess, fork } from 'child_process';
import { once } from 'events';
import * as fs from 'fs';
import { IncomingMessage, request } from 'http';
import { tmpdir } from 'os';
import { dirname, join, resolve, sep } from 'path';
import { Provider } from 'react-redux';
import { text } from 'stream/consumers';
import { testInPlayerModalId } from '../../../../../state/dialogs/constants';
import courseBuilder, {
  updateCourseData,
} from '../../../../../state/store/courseBuilderReducer';
import repoManager from '../../../../../state/store/repoManagerReducer';
import { TestInPlayerDialog } from './TestInPlayerDialog';

const repository = resolve(__dirname, '../../../../../../../../..');
const player = 'apps/cc-cmi5-player';

// These two stay unset when the setup stops before it reaches them.
let checkout: string;
let server: ChildProcess;
let port: number;

/** Sends a request to the player's server and returns the text of the answer. */
const ask = async (path: string, body?: string) => {
  const method = body ? 'POST' : 'GET';
  const sent = request({ host: '127.0.0.1', port, path, method });
  sent.end(body);
  const [answer]: IncomingMessage[] = await once(sent, 'response');
  const status = answer.statusCode ?? 0;
  if (status < 200 || status > 299) {
    throw new Error(`${method} ${path} was answered with status ${status}.`);
  }
  return text(answer);
};

// The server runs in a temporary checkout that holds only the files it needs, so
// that the lesson a developer has loaded stays as it is.
beforeAll(async () => {
  checkout = fs.mkdtempSync(join(tmpdir(), 'test-in-player-'));
  for (const path of [
    `${player}/webpack.config.js`,
    `${player}/devServer`,
    'packages/common/package.json',
  ]) {
    const source = join(repository, path);
    // The devServer folder is optional. The server names any other missing file.
    if (fs.existsSync(source)) {
      fs.cpSync(source, join(checkout, path), { recursive: true });
    }
  }

  server = fork(join(__dirname, 'test/playerServer.cjs'), {
    cwd: checkout,
    env: {
      ...process.env,
      NODE_PATH: join(repository, 'node_modules'),
      // Nx would keep a copy of its own files for every new checkout.
      NX_SKIP_NATIVE_FILE_CACHE: 'true',
    },
  });
  port = await new Promise<number>((done, fail) => {
    server.on('message', (message) =>
      typeof message === 'number' ? done(message) : fail(message),
    );
    server.on('error', fail);
    server.on('exit', () => fail(new Error('The player server stopped.')));
  });
}, 60_000);

afterAll(async () => {
  try {
    if (server) {
      const stopped = once(server, 'exit');
      // The result is false when the server has already stopped.
      if (server.kill('SIGKILL')) await stopped;
    }
  } finally {
    if (checkout) fs.rmSync(checkout, { recursive: true, force: true });
  }
});

describe('Test in player on desktop', () => {
  const { ipc, open } = window;

  afterEach(() => {
    window.ipc = ipc;
    window.open = open;
  });

  it('puts the current lesson where the player reads it', async () => {
    const lesson = { auName: 'Current lesson', dirPath: 'c/now', slides: [] };
    const earlier = { auName: 'Earlier lesson' };
    await ask('/test-config', JSON.stringify(earlier));

    const copy = join(checkout, player) + sep;
    const launches: { file: string; playerUrl: string }[] = [];
    window.open = () => null;
    window.ipc = {
      cmi5Build: () => Promise.reject(new Error('This spec builds nothing.')),
      // The desktop app resolves the path against the folder it runs in, writes
      // the file and opens the player. This one writes only inside the copy.
      testInPlayer: async (auJson, playerUrl, configPath) => {
        const file = resolve(checkout, configPath);
        launches.push({ file, playerUrl });
        if (!file.startsWith(copy)) return { success: false };
        fs.mkdirSync(dirname(file), { recursive: true });
        fs.writeFileSync(file, auJson);
        return { success: true };
      },
    };

    const store = configureStore({
      reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
      middleware: (getDefault) => getDefault({ serializableCheck: false }),
    });
    store.dispatch(
      updateCourseData({
        courseId: 'https://example.com/course',
        courseTitle: 'Course',
        blocks: [{ blockName: 'Block', aus: [lesson] }],
      }),
    );
    store.dispatch(
      setModal({ type: testInPlayerModalId, id: null, name: null }),
    );
    render(
      <Provider store={store}>
        <TestInPlayerDialog />
      </Provider>,
    );
    // The player reads the config.json beside its page.
    const page = screen.getByLabelText<HTMLInputElement>('CMI5 Player URL');
    const config = new URL('config.json', page.value).pathname;
    expect(JSON.parse(await ask(config))).toEqual(earlier);

    fireEvent.click(screen.getByRole('button', { name: 'Launch' }));
    await waitFor(() =>
      expect(launches).toEqual([
        { file: expect.stringContaining(copy), playerUrl: page.value },
      ]),
    );
    expect(JSON.parse(await ask(config))).toEqual(lesson);
  });
});
