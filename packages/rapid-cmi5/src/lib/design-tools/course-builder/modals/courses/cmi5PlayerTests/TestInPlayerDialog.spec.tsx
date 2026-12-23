import { configureStore } from '@reduxjs/toolkit';
import { commonAppReducer, setModal } from '@rapid-cmi5/ui';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChildProcess, fork } from 'child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'fs';
import { get, request } from 'http';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { Provider } from 'react-redux';
import { testInPlayerModalId } from '../../../../../state/dialogs/constants';
import courseBuilder, {
  updateCourseData,
} from '../../../../../state/store/courseBuilderReducer';
import repoManager from '../../../../../state/store/repoManagerReducer';
import { TestInPlayerDialog } from './TestInPlayerDialog';

const repository = resolve(__dirname, '../../../../../../../../..');
const player = 'apps/cc-cmi5-player';

let checkout: string;
let server: ChildProcess;
let port: number;

/** Sends a request to the player's server and returns the text of the answer. */
const ask = (path: string, body?: string) =>
  new Promise<string>((done, fail) => {
    const options = { host: '127.0.0.1', port, path };
    const sent = body ? request({ ...options, method: 'POST' }) : get(options);
    sent.on('error', fail);
    sent.on('response', (answer) => {
      let text = '';
      answer.setEncoding('utf8');
      answer.on('data', (part) => (text += part));
      answer.on('end', () => done(text));
    });
    sent.end(body);
  });

// The server runs from a copy of the player, so that the lesson a developer has
// loaded stays as it is.
beforeAll(async () => {
  checkout = realpathSync(mkdtempSync(join(tmpdir(), 'test-in-player-')));
  const source = join(repository, player);
  cpSync(source, join(checkout, player), {
    recursive: true,
    filter: (file) => file !== join(source, 'src'),
  });
  for (const folder of ['node_modules', 'packages']) {
    symlinkSync(join(repository, folder), join(checkout, folder), 'junction');
  }

  server = fork(join(__dirname, 'test/playerServer.cjs'), [checkout]);
  port = await new Promise<number>((done, fail) => {
    server.on('message', (message) => done(Number(message)));
    server.on('exit', () => fail(new Error('The player server stopped.')));
  });
}, 60_000);

afterAll(async () => {
  if (server.connected) {
    const stopped = new Promise((done) => server.on('exit', done));
    server.disconnect();
    await stopped;
  }
  rmSync(checkout, { recursive: true, force: true });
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

    const opened: string[] = [];
    window.open = () => null;
    window.ipc = {
      cmi5Build: () => Promise.reject(new Error('This spec builds nothing.')),
      // The desktop app writes the file relative to the checkout it runs in and
      // opens the player.
      testInPlayer: async (auJson, playerUrl, configPath) => {
        const file = join(checkout, configPath);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, auJson);
        opened.push(playerUrl);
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
    await waitFor(() => expect(opened).toEqual([page.value]));
    expect(JSON.parse(await ask(config))).toEqual(lesson);
  });
});
