import { X509Certificate } from 'crypto';
import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import tls from 'tls';
import type { CertIdentity, CertInfo } from '@rapid-cmi5/cmi5-build-common';
import { codeOf } from '../fileSystem/onDisk';

const CERTS_DIR = path.join(app.getPath('userData'), 'custom-certs');

function ensureCertsDir() {
  if (!fs.existsSync(CERTS_DIR)) {
    fs.mkdirSync(CERTS_DIR, { recursive: true });
  }
}

/**
 * Gives the text of a stored file. One that cannot be read is left out with a
 * warning, so that it does not decide what happens to the others.
 */
function readStored(filename: string): string | undefined {
  try {
    return fs.readFileSync(path.join(CERTS_DIR, filename), 'utf-8');
  } catch (error) {
    console.warn(`Left out ${filename}, which cannot be read:`, error);
    return undefined;
  }
}

/** The certificates that new connections trust beside those of the system. */
let trusted: string[] = [];
let isTrustExtended = false;

/**
 * Load all custom certs and add them to the TLS trust chain.
 * Call this once at app startup and after adding/removing certs.
 */
export function applyCustomCerts(): void {
  ensureCertsDir();

  trusted = fs
    .readdirSync(CERTS_DIR)
    .filter(
      (f) => f.endsWith('.pem') || f.endsWith('.crt') || f.endsWith('.cer'),
    )
    .flatMap((f) => readStored(f) ?? []);
  console.log(`Applied ${trusted.length} custom certificate(s)`);

  if (isTrustExtended) return;
  isTrustExtended = true;
  const originalCreateSecureContext = tls.createSecureContext;
  tls.createSecureContext = function (options = {}) {
    // A connection that takes up an earlier session does not check the
    // certificate of the server again, so each one starts a session of its own.
    if ('session' in options) options.session = undefined;
    const context = originalCreateSecureContext.call(tls, options);
    for (const cert of trusted) {
      try {
        context.context.addCACert(cert);
      } catch (err) {
        console.warn('Failed to add custom cert:', err);
      }
    }
    return context;
  };
}

const certificateBlock =
  /-----BEGIN CERTIFICATE-----.+?-----END CERTIFICATE-----/gs;

/** A mark without its other half, or a file that ends inside a mark. */
const halfCertificate = /-----(BEGIN|END) CERTIFICATE-----/;
const cutMark = /-----[BE][A-Z ]*-{0,4}$/;

/** Gives the certificates of a chosen file, or says why it cannot be added. */
function parseFile(filename: string, contents: string): X509Certificate[] {
  if (!/\.(pem|crt|cer)$/i.test(filename)) {
    throw new Error('Choose a .pem, .crt or .cer file.');
  }
  if (contents.includes('PRIVATE KEY-----')) {
    throw new Error(
      'This file also holds a private key. Export the certificate alone and add that file.',
    );
  }
  const rest = contents.replace(certificateBlock, '').trimEnd();
  if (halfCertificate.test(rest) || cutMark.test(rest)) {
    throw new Error(
      'This file is not complete. A certificate in it is cut off.',
    );
  }
  const certs = parseCerts(contents);
  if (!certs) {
    throw new Error('This file holds a certificate that cannot be read.');
  }
  if (!certs.length) {
    throw new Error('This file holds no certificate in PEM format.');
  }
  return certs;
}

function parseCerts(contents: string): X509Certificate[] | undefined {
  const blocks = contents.match(certificateBlock);
  try {
    return (blocks ?? []).map((block) => new X509Certificate(block));
  } catch {
    return undefined;
  }
}

function identityOf(cert: X509Certificate): CertIdentity {
  // A certificate can leave a name empty, and then there is no text at all.
  const oneLine = (name?: string) => name?.split('\n').join(', ') ?? '';
  return {
    subject: oneLine(cert.subject),
    issuer: oneLine(cert.issuer),
    validTo: new Date(cert.validTo).toISOString(),
    fingerprint: cert.fingerprint256,
  };
}

/** Tells what a chosen file holds, so that it can be checked before it is added. */
export function readCert(filename: string, contents: string): CertIdentity[] {
  return parseFile(filename, contents).map(identityOf);
}

/**
 * List all installed custom certificates.
 */
export function listCerts(): CertInfo[] {
  ensureCertsDir();

  const certFiles = fs
    .readdirSync(CERTS_DIR)
    .filter(
      (f) => f.endsWith('.pem') || f.endsWith('.crt') || f.endsWith('.cer'),
    );

  return certFiles.map((filename) => {
    // The entry itself is asked, because a link can lead to nothing.
    const stat = fs.lstatSync(path.join(CERTS_DIR, filename));
    const certs = parseCerts(readStored(filename) ?? '');

    return {
      id: Buffer.from(filename).toString('base64url'),
      filename,
      addedAt: stat.mtime.toISOString(),
      identities: certs?.length ? certs.map(identityOf) : undefined,
    };
  });
}

/**
 * Add a certificate file. Returns the new cert info.
 */
export function addCert(filename: string, contents: string): CertInfo {
  ensureCertsDir();

  const certs = parseFile(filename, contents);

  const safeName = filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.\w+$/, (ending) => ending.toLowerCase());
  const destPath = path.join(CERTS_DIR, safeName);

  try {
    // Only what was read is stored, so that nothing else of the file is trusted.
    fs.writeFileSync(destPath, certs.join(''), { flag: 'wx' });
    applyCustomCerts();
  } catch (error) {
    if (codeOf(error) === 'EEXIST') {
      throw new Error(`Certificate "${safeName}" already exists.`);
    }
    // What was written so far would be trusted at the next start.
    fs.rmSync(destPath, { force: true });
    throw error;
  }

  return {
    id: Buffer.from(safeName).toString('base64url'),
    filename: safeName,
    addedAt: new Date().toISOString(),
    identities: certs.map(identityOf),
  };
}

/**
 * Remove a certificate by its ID.
 */
export function removeCert(id: string): void {
  ensureCertsDir();

  const filename = Buffer.from(id, 'base64url').toString('utf-8');
  const fullPath = path.join(CERTS_DIR, filename);

  if (path.dirname(fullPath) !== CERTS_DIR) {
    throw new Error('Invalid certificate ID');
  }

  if (!fs.existsSync(fullPath)) {
    throw new Error('Certificate not found');
  }

  fs.unlinkSync(fullPath);
  applyCustomCerts();
}
