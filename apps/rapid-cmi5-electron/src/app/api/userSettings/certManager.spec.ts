import { execFileSync } from 'child_process';
import { app } from 'electron';
import fs from 'fs';
import https from 'https';
import type { AddressInfo } from 'net';
import type os from 'os';
import path from 'path';
import tls from 'tls';
import {
  addCert,
  applyCustomCerts,
  listCerts,
  readCert,
  removeCert,
} from './certManager';

// The certificates are made for each run and are gone after it. The files, the
// servers and the connections are real, and only the folder of the app is not.
jest.mock('electron', () => {
  const { mkdtempSync, realpathSync } = jest.requireActual<typeof fs>('fs');
  const { tmpdir } = jest.requireActual<typeof os>('os');
  const folder = realpathSync(mkdtempSync(`${tmpdir()}/rc5-certs-`));
  return { app: { getPath: () => folder } };
});

const userData = app.getPath('userData');
const store = path.join(userData, 'custom-certs');
const made = path.join(userData, 'made');
const stored = () => fs.readdirSync(store).sort();
const originalCreateSecureContext = tls.createSecureContext;

function make(name: string, subject: string, ...more: string[]) {
  const file = (ending: string) => path.join(made, `${name}.${ending}`);
  execFileSync(
    'openssl',
    [
      ...['req', '-x509', '-newkey', 'ec', '-nodes', '-days', '30'],
      ...['-pkeyopt', 'ec_paramgen_curve:prime256v1', '-subj', subject],
      ...['-keyout', file('private'), '-out', file('crt'), ...more],
    ],
    { stdio: 'pipe' },
  );
  return {
    cert: fs.readFileSync(file('crt'), 'utf8'),
    key: fs.readFileSync(file('private'), 'utf8'),
  };
}

/** Makes an authority and a server that shows a certificate of it. */
function makeAuthority(name: string) {
  const authority = make(name, `/O=Made up/CN=${name} authority`);
  const server = https.createServer(
    make(
      `${name}-server`,
      '/CN=localhost',
      ...['-CA', path.join(made, `${name}.crt`)],
      ...['-CAkey', path.join(made, `${name}.private`)],
      ...['-addext', 'subjectAltName=DNS:localhost'],
      ...['-addext', 'basicConstraints=critical,CA:FALSE'],
    ),
    // Each request needs a new connection, as the first one after a change does.
    (_request, response) =>
      response.setHeader('connection', 'close').end('reached'),
  );
  return { ...authority, server };
}

let first: ReturnType<typeof makeAuthority>;
let second: ReturnType<typeof makeAuthority>;
const agent = new https.Agent({ keepAlive: true });

const refused = 'UNABLE_TO_VERIFY_LEAF_SIGNATURE';
const addressOf = ({ server }: { server: https.Server }) =>
  `https://localhost:${(server.address() as AddressInfo).port}/`;

/** Asks a server the two ways the app does, and gives what came of each. */
async function reach(authority: { server: https.Server }) {
  const byFetch = fetch(addressOf(authority)).then(
    (response) => response.text(),
    (error: { cause?: { code?: string } }) => error.cause?.code,
  );
  const byAgent = new Promise((resolve) =>
    https
      .get(addressOf(authority), { agent }, (response) =>
        response.on('data', (data) => resolve(String(data))),
      )
      .on('error', (error: NodeJS.ErrnoException) => resolve(error.code)),
  );
  return Promise.all([byFetch, byAgent]);
}

beforeAll(async () => {
  fs.mkdirSync(made);
  first = makeAuthority('first');
  second = makeAuthority('second');
  for (const { server } of [first, second])
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
});

beforeEach(() => applyCustomCerts());

afterEach(() => {
  for (const { id } of listCerts()) removeCert(id);
});

afterAll(() => {
  tls.createSecureContext = originalCreateSecureContext;
  agent.destroy();
  first.server.close();
  second.server.close();
  fs.rmSync(userData, { recursive: true });
});

describe('a file that is chosen', () => {
  test('is described by what is in it and is not stored', () => {
    const [identity, ...others] = readCert('any name.pem', first.cert);
    expect(others).toEqual([]);
    expect(identity).toEqual({
      subject: 'O=Made up, CN=first authority',
      issuer: 'O=Made up, CN=first authority',
      validTo: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      fingerprint: expect.stringMatching(/^([\dA-F]{2}:){31}[\dA-F]{2}$/),
    });
    expect(stored()).toEqual([]);
  });

  test('is described with every certificate that it holds', () => {
    expect(
      readCert('chain.pem', first.cert + second.cert).map((c) => c.subject),
    ).toEqual([
      'O=Made up, CN=first authority',
      'O=Made up, CN=second authority',
    ]);
  });
});

const damaged =
  '-----BEGIN CERTIFICATE-----\nbm90IG9uZQ==\n-----END CERTIFICATE-----\n';
test.each([
  {
    what: 'text',
    file: () => ['notes.pem', 'Only notes'],
    reason: 'This file holds no certificate in PEM format.',
  },
  {
    what: 'a damaged certificate',
    file: () => ['damaged.crt', damaged],
    reason: 'This file holds a certificate that cannot be read.',
  },
  {
    what: 'a good certificate and a damaged one',
    file: () => ['chain.crt', first.cert + damaged],
    reason: 'This file holds a certificate that cannot be read.',
  },
  ...['-----END CERTIFICATE-----', 'TIFICATE-----'].map((missing) => ({
    what: `two certificates, cut off before "${missing}" of the second`,
    file: () => [
      'cut.pem',
      first.cert + second.cert.slice(0, second.cert.lastIndexOf(missing)),
    ],
    reason: 'This file is not complete. A certificate in it is cut off.',
  })),
  {
    what: 'a certificate and the start of another',
    file: () => ['cut.pem', `${first.cert}-----BEGIN CERTIF`],
    reason: 'This file is not complete. A certificate in it is cut off.',
  },
  {
    what: 'a file of another type',
    file: () => ['first.txt', first.cert],
    reason: 'Choose a .pem, .crt or .cer file.',
  },
  {
    what: 'a certificate with its private key',
    file: () => ['both.pem', first.cert + first.key],
    reason:
      'This file also holds a private key. Export the certificate alone and add that file.',
  },
])(
  'a chosen file is refused, and nothing is stored: $what',
  ({ file, reason }) => {
    const [name, contents] = file();
    expect(() => readCert(name, contents)).toThrow(reason);
    expect(() => addCert(name, contents)).toThrow(reason);
    expect(stored()).toEqual([]);
  },
);

describe('the list', () => {
  test('shows who an added certificate belongs to', () => {
    const added = addCert('Own Server.PEM', first.cert);
    expect(stored()).toEqual(['Own_Server.pem']);
    expect(listCerts()).toEqual([
      {
        ...added,
        addedAt: expect.any(String),
        identities: readCert('own.pem', first.cert),
      },
    ]);
  });

  test('keeps the stored file when another one has its name', () => {
    addCert('own.pem', first.cert);
    expect(() => addCert('own.pem', second.cert)).toThrow(
      'Certificate "own.pem" already exists.',
    );
    expect(listCerts()[0].identities).toEqual(readCert('own.pem', first.cert));
  });

  test('stores only the certificates of a file', () => {
    addCert('own.pem', `Some notes\n${first.cert}\nMore notes`);
    const text = fs.readFileSync(path.join(store, 'own.pem'), 'utf8');
    expect(text).not.toContain('notes');
    expect(readCert('own.pem', text)).toEqual(readCert('own.pem', first.cert));
  });

  test('stores the certificate of a file that also holds other PEM parts', () => {
    const other =
      '-----BEGIN DH PARAMETERS-----\nAAAA\n-----END DH PARAMETERS-----';
    addCert('own.pem', `-----\n${first.cert}${other}`);
    expect(listCerts()[0].identities).toEqual(readCert('own.pem', first.cert));
  });

  test('still names a stored file that cannot be read, so that it can go', () => {
    fs.writeFileSync(path.join(store, 'earlier.pem'), 'damaged');
    const [cert] = listCerts();
    expect(cert).toMatchObject({ filename: 'earlier.pem' });
    expect(cert.identities).toBeUndefined();
    removeCert(cert.id);
    expect(listCerts()).toEqual([]);
  });
});

describe('an entry that cannot be read', () => {
  const folder = path.join(store, 'folder.pem');
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    fs.mkdirSync(folder);
  });
  afterEach(() => {
    warn.mockRestore();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  test('does not keep the others from being trusted at the start', async () => {
    fs.writeFileSync(path.join(store, 'first.pem'), first.cert);
    applyCustomCerts();
    expect(await reach(first)).toEqual(['reached', 'reached']);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('folder.pem'),
      expect.objectContaining({ code: 'EISDIR' }),
    );
  });

  test('does not keep a removed certificate trusted', async () => {
    const { id } = addCert('first.pem', first.cert);
    expect(await reach(first)).toEqual(['reached', 'reached']);
    removeCert(id);
    expect(await reach(first)).toEqual([refused, refused]);
  });

  test('is listed beside the others', () => {
    addCert('first.pem', first.cert);
    expect(
      listCerts().map(({ filename, identities }) => [
        filename,
        identities?.length,
      ]),
    ).toEqual([
      ['first.pem', 1],
      ['folder.pem', undefined],
    ]);
  });
});

test('an add that fails part way leaves nothing that is trusted later', async () => {
  const write = fs.writeFileSync;
  const full = jest
    .spyOn(fs, 'writeFileSync')
    .mockImplementationOnce((file, data) => {
      // The disk is full after the first of the two certificates.
      write(file, String(data).slice(0, first.cert.length + 100));
      throw Object.assign(new Error('The disk is full'), { code: 'ENOSPC' });
    });
  const add = () => addCert('both.pem', first.cert + second.cert);
  expect(add).toThrow('The disk is full');
  full.mockRestore();

  expect(stored()).toEqual([]);
  applyCustomCerts();
  expect(await reach(first)).toEqual([refused, refused]);
  expect(add().identities).toHaveLength(2);
});

test('uses each change for new connections at once', async () => {
  const both = async () => [await reach(first), await reach(second)];
  const no = [refused, refused];
  const yes = ['reached', 'reached'];
  expect(await both()).toEqual([no, no]);
  const extended = tls.createSecureContext;

  const one = addCert('first.pem', first.cert);
  expect(await both()).toEqual([yes, no]);
  const other = addCert('second.pem', second.cert);
  // The second round can take up the session of the first one.
  expect(await both()).toEqual([yes, yes]);
  expect(await both()).toEqual([yes, yes]);

  removeCert(one.id);
  expect(await both()).toEqual([no, yes]);
  removeCert(other.id);
  expect(await both()).toEqual([no, no]);

  addCert('first.pem', first.cert);
  expect(await both()).toEqual([yes, no]);
  // The trust is extended once, however often the list changes.
  expect(tls.createSecureContext).toBe(extended);
});
