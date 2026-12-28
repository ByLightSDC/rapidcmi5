import { mkdtempSync, mkdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { requestFromRenderer } from '../rendererBridge';
import { registerCreateCourse } from './createCourse';

// The real module brings a Markdown parser that Jest cannot read.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  CreateCourseInputSchema: { shape: {} },
}));
jest.mock('../rendererBridge', () => ({ requestFromRenderer: jest.fn() }));
jest.mock('../directiveValidation', () => ({
  validateCourseDirectives: () => ({ ok: true }),
}));

const given = 'https://example.com/field';
let rootDir: string;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), 'rc5-tools-'));
  mkdirSync(join(rootDir, 'project'));
});
afterEach(() => rmSync(rootDir, { recursive: true, force: true }));

it.each([
  ['nothing about an id that was written as given', given, ''],
  [
    'the new id of the course',
    `${given}/own`,
    ` Its courseId is now "${given}/own".`,
  ],
])('answers with %s', async (_name, courseId, note) => {
  jest
    .mocked(requestFromRenderer)
    .mockResolvedValue({ requestId: 'id', ok: true, courseId } as never);
  const registerTool = jest.fn();
  registerCreateCourse({ registerTool } as never, {
    rootDir,
    getMainWindow: () => ({ isDestroyed: () => false }) as never,
  });
  const [, , call] = registerTool.mock.calls[0];

  const answer = await call({
    repoName: 'project',
    courseTitle: 'Field',
    courseId: given,
    blocks: [],
  });

  expect(answer).toEqual({
    content: [
      {
        type: 'text',
        text: `Created course "Field" in project "project".${note}`,
      },
    ],
    structuredContent: { ok: true, courseId },
  });
});
