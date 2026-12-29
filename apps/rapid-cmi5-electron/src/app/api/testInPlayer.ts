import fs from 'fs';
import http from 'http';
import https from 'https';
import { text } from 'stream/consumers';
import { pipeline } from 'stream/promises';
import { playerOrigin } from '../editorLinks';
import type { cmi5Builder } from './cmi5Builder/build';
import { codeOf } from './fileSystem/onDisk';
import type { ElectronFsHandler } from './fileSystem/fileSystem';
import { projectsFolder } from './fileSystem/projectPath';

/** What the page names. Every part is checked here before it is used. */
export interface TestedLesson {
  project: string;
  course: string;
  lesson: string;
  playerUrl: string;
}

/** Milliseconds that the player can be silent, which it is while it unpacks a course. */
const silenceLimit = 120_000;

/**
 * Posts a file and returns the answer, or null when the player stays silent. A
 * redirect is an answer like any other.
 */
async function postFile(address: URL, file: string) {
  const { size } = await fs.promises.stat(file);
  const { request } = address.protocol === 'https:' ? https : http;
  const sent = request(address, {
    method: 'POST',
    // The shared agent can have a proxy, and the player runs on this computer.
    agent: false,
    headers: {
      'content-type': 'application/octet-stream',
      'content-length': size,
    },
  });
  const answered = new Promise<http.IncomingMessage>((resolve, reject) => {
    sent.on('response', resolve);
    sent.on('error', reject);
  });
  const silence = new Promise<null>((resolve) => {
    sent.setTimeout(silenceLimit, () => resolve(null));
  });
  // A player that refuses the course can answer before it has read all of it, so
  // only the answer counts. A failure of the file ends the request as well.
  pipeline(fs.createReadStream(file), sent).catch(() => undefined);
  try {
    const read = answered.then(async (answer) => ({
      status: answer.statusCode ?? 0,
      body: await text(answer),
    }));
    return await Promise.race([read, silence]);
  } finally {
    sent.destroy();
  }
}

/** The reason that the player gives, or null when it has loaded the lesson. */
function refusalOf({ status, body }: { status: number; body: string }) {
  let answer: { success?: unknown; error?: unknown } | null = null;
  try {
    answer = JSON.parse(body);
  } catch {
    // Another program can use the address, and its page is no answer.
  }
  if (status === 200 && answer?.success === true) return null;
  return typeof answer?.error === 'string'
    ? answer.error
    : `The answer at this address is not one of the player (status ${status}). Check the player address.`;
}

/**
 * Loads a lesson with its course into the player that runs on this computer. The
 * course is read from the disk, so it is the one that was saved last.
 */
export async function testInPlayer(
  handler: ElectronFsHandler,
  builder: cmi5Builder,
  { project, course, lesson, playerUrl }: TestedLesson,
): Promise<void> {
  const origin = playerOrigin(playerUrl);
  const { projectPath, coursePath } = await handler.resolveCourse(
    project,
    course,
  );
  const { tempPath, lessonDirPath, courseDirPath } = await builder.buildTestZip(
    coursePath,
    () => handler.getExportTree(`${projectsFolder}/${project}/${course}`),
    project,
    course,
    projectPath,
    lesson,
  );
  try {
    const address = new URL('/upload-lesson-zip', origin);
    address.search = String(
      new URLSearchParams({ lessonDirPath, courseDirPath }),
    );
    const answer = await postFile(address, tempPath).catch((error: unknown) => {
      console.error('The player cannot be reached', error);
      const code = codeOf(error);
      throw new Error(
        `The player cannot be reached at ${origin}${code && ` (${code})`}. Start it and try again.`,
      );
    });
    if (!answer)
      throw new Error(
        `The player at ${origin} does not answer. Restart it and try again.`,
      );
    const refusal = refusalOf(answer);
    if (refusal) throw new Error(refusal);
  } finally {
    await fs.promises.rm(tempPath, { force: true }).catch((error) => {
      console.warn('Failed to remove the package of the lesson', error);
    });
  }
}
