import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { createLessonDraft as CreateLessonDraft } from '@rapid-cmi5/cmi5-build-common';
import { build } from 'esbuild';
import { chatTools } from '../../assistant/chatTools';

type Bundle = typeof import('./lesson') & {
  createLessonDraft: typeof CreateLessonDraft;
  instructions: string;
};
let bundle: Bundle;

// The test setup replaces the Markdown parser with a mock, so the tools are
// bundled with the real one first.
beforeAll(async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        export * from './lesson';
        export { instructions } from '../../assistant/instructions';
        export { createLessonDraft } from '@rapid-cmi5/cmi5-build-common';
      `,
      resolveDir: __dirname,
    },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
  });
  const loaded = { exports: {} as Bundle };
  new Function('module', 'exports', 'require', outputFiles[0].text)(
    loaded,
    loaded.exports,
    require,
  );
  bundle = loaded.exports;
}, 60_000);

const lab = { uuid: 'a-uuid', name: 'Trace it' };

/** Connects an assistant to the lesson tools. */
async function connect(
  hasLabSearch: boolean,
  course?: (
    outline: unknown,
    previousLesson?: number,
  ) => Promise<{ text: string }>,
) {
  const draft = bundle.createLessonDraft({
    newId: () => 'one',
    findLabs: hasLabSearch ? async () => [lab] : undefined,
  });
  const server = new McpServer({ name: 'lesson', version: '1' });
  bundle.registerLessonTools(server, { ...draft, course });
  const client = new Client({ name: 'assistant', version: '1' });
  const [one, other] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(one), client.connect(other)]);
  const use = async (name: string, args: Record<string, unknown>) => {
    const { content, isError } = await client.callTool({
      name,
      arguments: args,
    });
    return { text: JSON.stringify(content), isError };
  };
  return { client, draft, use };
}

const outline = {
  title: 'Sign-ins',
  goal: 'Read a log.',
  slides: [{ title: 'Try it', goal: 'Practise.', practice: 'quiz' }],
};
const quiz = (mark: string) =>
  `:::quiz\n### Is it?\n- [${mark}] a\n- [ ] b\n:::`;

describe('the lesson tools', () => {
  test('fill a draft, and name the fault of a slide that is not taken', async () => {
    const { draft, use } = await connect(false);
    expect((await use('rc5_propose_outline', outline)).isError).toBeFalsy();
    const write = (mark: string) =>
      use('rc5_write_slide', { number: 1, markdown: quiz(mark) });
    const refused = await write(' ');
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('has no right answer');
    expect(draft.current()?.slides[0].markdown).toBeUndefined();
    expect((await write('x')).isError).toBeFalsy();
    expect(draft.current()?.slides[0].markdown).toContain('"cmi5QuizId"');
  });

  test('refuse an outline without a slide', async () => {
    const { draft, use } = await connect(false);
    const { isError } = await use('rc5_propose_outline', {
      ...outline,
      slides: [],
    });
    expect(isError).toBe(true);
    expect(draft.current()).toBeUndefined();
  });

  test('search a lab only where the app can', async () => {
    const toolsOf = async ({ client }: Awaited<ReturnType<typeof connect>>) =>
      JSON.stringify((await client.listTools()).tools);
    const without = await toolsOf(await connect(false));
    expect(without).not.toMatch(/rc5_find_lab|"lab":/);
    const connected = await connect(true);
    expect(await toolsOf(connected)).toMatch(/"lab":.*"rc5_find_lab"/);
    const { text } = await connected.use('rc5_find_lab', { words: 'trace' });
    expect(text).toContain('a-uuid | Trace it');
  });

  test('leave the instructions of the chat short', () => {
    // A token of these texts is about four letters.
    const tokens = bundle.instructions.length / 4;
    expect(tokens).toBeLessThanOrEqual(1000);
  });

  test('are offered in the chat', () => {
    expect(chatTools).toEqual(
      expect.arrayContaining(['rc5_propose_outline', 'rc5_write_slide']),
    );
  });
});

test('a revised outline carries its position in the previous plan', async () => {
  const { use } = await connect(false, async (_, position) => ({
    text: 'From lesson ' + position,
  }));
  const revise = (previousLesson: number) =>
    use('rc5_propose_outline', {
      ...outline,
      course: true,
      previousLesson,
    });
  expect((await revise(2)).text).toContain('From lesson 2');
  expect((await revise(0)).isError).toBe(true);
});
