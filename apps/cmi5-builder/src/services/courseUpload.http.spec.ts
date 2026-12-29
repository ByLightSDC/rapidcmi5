import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { CourseData } from '@rapid-cmi5/cmi5-build-common';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AuMappingService } from './auMappingService';
import { MoodleUploadServiceV2 } from './moodle/moodleUploadServiceV2';
import { OpendashUploadService } from './openDash/opendashUploadService';

/** The upload services send a course package to a real server here. */
type Reply = { status: number; body?: unknown; location?: string };
type SentRequest = {
  line: string;
  host?: string;
  authorization?: string;
  contentType: string;
  body: Buffer;
};

// The package is longer than one read of the file and holds every byte value.
const packageBytes = Buffer.from(
  Array.from(
    { length: 200_000 },
    (_, index) => (index * 31 + (index >> 8)) % 256,
  ),
);

let folder: string;
let zipPath: string;
let server: http.Server;
let port: number;
let requests: SentRequest[];
let replies: Record<string, Reply>;

beforeAll(async () => {
  // Requests to this computer stay on it, whatever proxy the computer uses.
  for (const name of ['NO_PROXY', 'no_proxy']) {
    vi.stubEnv(name, '127.0.0.1,localhost');
  }
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'course-upload-'));
  zipPath = path.join(folder, 'lake course é.zip');
  fs.writeFileSync(zipPath, packageBytes);

  server = http.createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part);
    const line = `${request.method} ${request.url}`;
    requests.push({
      line,
      host: request.headers.host,
      authorization: request.headers.authorization,
      contentType: request.headers['content-type'] ?? '',
      body: Buffer.concat(parts),
    });
    const { status, body, location } = replies[line.split('?')[0]] ?? {
      status: 404,
    };
    response.writeHead(status, {
      'content-type': 'application/json',
      ...(location && { location }),
    });
    response.end(body === undefined ? '' : JSON.stringify(body));
  });
  // Both names of this computer lead here, so a redirect can change the host.
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(folder, { recursive: true });
});

beforeEach(() => {
  requests = [];
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => vi.restoreAllMocks());

/** Reads the fields of an upload the way a server does. */
async function readFields({ body, contentType }: SentRequest) {
  const form = await new Response(new Uint8Array(body), {
    headers: { 'content-type': contentType },
  }).formData();
  const fields: Record<string, unknown> = {};
  for (const [name, value] of form.entries()) {
    fields[name] =
      typeof value === 'string'
        ? value
        : {
            name: value.name,
            isWhole: packageBytes.equals(
              Buffer.from(await value.arrayBuffer()),
            ),
          };
  }
  return fields;
}

const wholePackage = { name: 'lake course é.zip', isWhole: true };

describe('upload to Moodle', () => {
  const rest = 'POST /site/webservice/rest/server.php';
  const upload = 'POST /site/webservice/upload.php';
  const send = () =>
    new MoodleUploadServiceV2({
      wstoken: 'made-up',
      baseUrl: `http://127.0.0.1:${port}/site/`,
    }).uploadCourse({
      zipPath,
      projectIdentifier: 'https://example.com/lakes?unit=1&part=2',
      projectName: 'Lakes & rivers',
      deployToCourses: ['4', '7'],
    });

  beforeEach(() => {
    replies = {
      [rest]: { status: 200, body: { projects: [] } },
      [upload]: { status: 200, body: [{ itemid: 42 }] },
    };
  });

  it('sends the whole file and then adds it to the courses', async () => {
    await send();

    expect(requests.map(({ line }) => line)).toEqual([rest, upload, rest]);
    expect(await readFields(requests[1])).toEqual({
      token: 'made-up',
      filearea: 'draft',
      file_1: wholePackage,
    });
    expect(requests[2].contentType).toBe('application/x-www-form-urlencoded');
    expect(
      Object.fromEntries(new URLSearchParams(requests[2].body.toString())),
    ).toEqual({
      wstoken: 'made-up',
      wsfunction: 'local_rapidcmi5_deploy_package',
      moodlewsrestformat: 'json',
      draftitemid: '42',
      project_identifier: 'https://example.com/lakes?unit=1&part=2',
      project_name: 'Lakes & rivers',
      version: '1.0.0',
      'deploy_to_courses[0]': '4',
      'deploy_to_courses[1]': '7',
    });
  });

  it('stops when the server does not take the file', async () => {
    replies[upload] = { status: 413, body: { message: 'Too large' } };

    await expect(send()).rejects.toMatchObject({
      isAxiosError: true,
      response: { status: 413, data: { message: 'Too large' } },
    });
    expect(requests).toHaveLength(2);
  });

  it('sends the whole file again to a new address', async () => {
    replies[upload] = { status: 307, location: '/moved/upload.php' };
    replies['POST /moved/upload.php'] = { status: 200, body: { itemid: 43 } };
    await send();

    expect(requests.map(({ line }) => line)).toEqual([
      rest,
      upload,
      'POST /moved/upload.php',
      rest,
    ]);
    expect(await readFields(requests[2])).toEqual({
      token: 'made-up',
      filearea: 'draft',
      file_1: wholePackage,
    });
  });
});

describe('upload to OpenDash', () => {
  const courses = 'GET /service-arch-api/v1/activities';
  const upload = 'POST /service-arch-api/v2/lms/courses/import/cmi5';
  const job = 'GET /service-arch-api/jobs/imports/7';
  const send = () =>
    new OpendashUploadService({
      jwt: 'made-up',
      baseUrl: `http://127.0.0.1:${port}/`,
      useRealAuid: false,
    }).uploadCourse(
      { courseTitle: 'Lakes & rivers' } as CourseData,
      {} as AuMappingService,
      zipPath,
    );

  beforeEach(() => {
    replies = {
      [courses]: { status: 200, body: { data: [] } },
      [upload]: { status: 202, body: { id: 7, queueName: 'imports' } },
      [job]: { status: 200, body: { state: 'completed' } },
    };
  });

  it('looks for the course, sends the whole file and waits for it', async () => {
    await send();

    expect(requests.map(({ line }) => line)).toEqual([
      `${courses}?$skip=0&$take=10&$search=Lakes+%26+rivers&$orderBy=name+asc`,
      upload,
      job,
    ]);
    expect(requests.map(({ authorization }) => authorization)).toEqual(
      Array(3).fill('Bearer made-up'),
    );
    expect(await readFields(requests[1])).toEqual({
      file: wholePackage,
      overwrite: 'false',
    });
  });

  it('names the status when the server does not take the file', async () => {
    replies[upload] = { status: 413 };

    await expect(send()).rejects.toThrow('Course upload failed (HTTP 413)');
  });

  it('sends the file but not the sign-in to another host', async () => {
    replies[upload] = {
      status: 307,
      location: `http://localhost:${port}/moved`,
    };
    replies['POST /moved'] = { status: 200, body: {} };
    await send();

    const moved = requests[2];
    expect(moved.line).toBe('POST /moved');
    expect(moved.host).toBe(`localhost:${port}`);
    expect(moved.authorization).toBeUndefined();
    expect((await readFields(moved))['file']).toEqual(wholePackage);
  });
});
