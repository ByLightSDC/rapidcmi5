/**
 * Compares two runs of the generator. Each run is first checked against its
 * own manifest. The manifests must then agree apart from the hashes, and every
 * file must be the same, except the few that the old editors write with the
 * time, random ids or a new recording. Those may differ only in the masked
 * values, and a recording only by being another video.
 * Usage: node scripts/old-courses/compare.mjs <first folder> <second folder>
 */
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const folders = process.argv.slice(2);
if (folders.length !== 2) {
  console.error(
    'Usage: node scripts/old-courses/compare.mjs <first folder> <second folder>',
  );
  process.exit(2);
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// These are the only values that differ between two runs of the same release.
const masks = [
  // Times come first, because an id can start with one.
  [/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, '<time>'],
  [/\b\d{14}-(?=[0-9a-f]{8}-)/g, '<time>-'],
  [/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '<uuid>'],
  [/\banim_\d{13}_[a-z0-9]+/g, '<animation>'],
  // The key of a node in the editor counts every node made since the start.
  [/targetNodeKey: "\d+"/g, 'targetNodeKey: "<key>"'],
];
const mask = (text) =>
  masks.reduce(
    (result, [pattern, name]) => result.replace(pattern, name),
    text,
  );

// Only files with these names hold the masked values. Any other file has to
// be the same in both runs, byte for byte.
const maskedNames = [
  /^cmi5\.xml$/,
  /^UCC_Schema\.json$/,
  /^RC5\.yaml$/,
  /^slide-\d+\.md$/,
  /^config\.json$/,
];
const isMasked = (path) =>
  maskedNames.some((pattern) => pattern.test(basename(path)));
const isRecording = (path) => basename(path) === 'clip.webm';

/** Reads a variable size integer of EBML, with or without its marker. */
function vint(data, at, keepMarker) {
  const first = data[at];
  if (first === undefined || first === 0) return undefined;
  const length = Math.clz32(first) - 23;
  if (at + length > data.length) return undefined;
  let value = keepMarker ? first : first & (0xff >> length);
  for (let index = 1; index < length; index++) {
    value = value * 256 + data[at + index];
  }
  const unknown = !keepMarker && value === 2 ** (7 * length) - 1;
  return { value, length, unknown };
}

// The elements of a WebM file that hold the tracks and the frames.
const ebml = 0x1a45dfa3;
const containers = new Set([
  0x18538067, // Segment
  0x1654ae6b, // Tracks
  0xae, // TrackEntry
  0x1f43b675, // Cluster
  0xa0, // BlockGroup
]);
const trackNumber = 0xd7;
const trackType = 0x83;
const blocks = new Set([0xa3, 0xa1]); // SimpleBlock and Block

/**
 * Says whether the data is a WebM file with a video track and at least one
 * frame of that track. The elements are walked in order, entering the ones
 * that hold others and skipping the rest.
 */
function isVideo(data) {
  if (data.length < 4 || data.readUInt32BE(0) !== ebml) return false;
  let at = 0;
  let track;
  const videoTracks = new Set();
  const framedTracks = new Set();
  while (at < data.length) {
    const id = vint(data, at, true);
    const size = id && vint(data, at + id.length, false);
    if (!size) return false;
    const start = at + id.length + size.length;
    if (containers.has(id.value)) {
      at = start;
      if (id.value === 0xae) track = {};
      continue;
    }
    if (size.unknown || start + size.value > data.length) return false;
    const body = data.subarray(start, start + size.value);
    if (id.value === trackNumber && track)
      track.number = body.readUIntBE(0, body.length);
    if (id.value === trackType && track)
      track.type = body.readUIntBE(0, body.length);
    if (track?.number !== undefined && track.type === 1) {
      videoTracks.add(track.number);
    }
    if (blocks.has(id.value) && body.length > 4) {
      framedTracks.add(vint(body, 0, false)?.value);
    }
    at = start + size.value;
  }
  return [...videoTracks].some((number) => framedTracks.has(number));
}

async function read(folder) {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  const files = new Map();
  for (const entry of entries.filter((item) => item.isFile())) {
    const path = join(entry.parentPath, entry.name);
    files.set(path.slice(folder.length + 1), await readFile(path));
  }
  return files;
}

/** The package notes that mark a package built before the project changed. */
function preConversion(manifest) {
  const names = new Set();
  for (const [set, { courses = {} }] of Object.entries(manifest.sets)) {
    for (const [course, { package: note }] of Object.entries(courses)) {
      if (note?.startsWith('pre-conversion')) names.add(`${set}/${course}`);
    }
  }
  return names;
}

/** Checks a run against its own manifest and its packages against the files. */
// The number of packaged project files that were checked against a run.
const checked = { count: 0 };

function validate(folder, files, manifest) {
  const problems = [];
  const skipped = preConversion(manifest);
  const listed = new Set(Object.keys(manifest.files));
  for (const path of files.keys()) {
    if (path === 'manifest.json' || path === 'README.md') continue;
    if (!listed.has(path)) problems.push(`${path} is not in the manifest`);
  }
  for (const [path, entry] of Object.entries(manifest.files)) {
    const data = files.get(path);
    if (!data) {
      problems.push(`${path} is in the manifest but missing`);
      continue;
    }
    if (sha256(data) !== entry.sha256) {
      problems.push(`${path} does not match its hash in the manifest`);
    }
    if (isRecording(path) && !isVideo(data)) {
      problems.push(`${path} has no video track with a frame`);
    }
    if (entry.route && !/^slide-\d+\.md$/.test(basename(path))) {
      problems.push(`${path} has a route but is not a slide`);
    }
    if (entry.lineEndings) {
      const crlf = data.includes('\r\n');
      if (crlf !== entry.lineEndings.startsWith('CRLF')) {
        problems.push(`${path} does not have the line endings it records`);
      }
    }
  }
  for (const [path, data] of files) {
    if (basename(path) !== 'files.json') continue;
    const [set, , course] = path.split('/');
    const project = manifest.sets[set]?.courses?.[course]?.project;
    const packaged = JSON.parse(data.toString());
    for (const [name, hash] of Object.entries(packaged)) {
      // The stored files of a package are the ones it lists.
      const stored = files.get(`${set}/packages/${course}/${name}`);
      if (stored && sha256(stored) !== hash) {
        problems.push(
          `${set}/packages/${course}/${name} is not the packaged file`,
        );
      }
      // A file of the project is packaged as it is in the project, unless
      // the package was built before the project changed.
      const inProject = name.match(/^compiled_course\/blocks\/[^/]+\/(.+)$/);
      const source =
        inProject &&
        files.get(`${set}/projects/${project}/${course}/${inProject[1]}`);
      if (source && !skipped.has(`${set}/${course}`)) {
        checked.count++;
        if (sha256(source) !== hash) {
          problems.push(`${path}: ${name} is not the file of the project`);
        }
      }
    }
  }
  return problems.map((problem) => `${folder}: ${problem}`);
}

/** The manifest without the hashes, which differ whenever a masked value does. */
const withoutHashes = (manifest) => ({
  ...manifest,
  files: Object.fromEntries(
    Object.entries(manifest.files).map(([path, entry]) => {
      const rest = { ...entry };
      delete rest.sha256;
      return [path, rest];
    }),
  ),
});

function comparePackaged(path, one, two, skipped) {
  const [a, b] = [JSON.parse(one.toString()), JSON.parse(two.toString())];
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  const problems = [];
  for (const name of names) {
    if (!(name in a) || !(name in b)) {
      problems.push(`${path}: ${name} is packaged in one run only`);
    } else if (
      a[name] !== b[name] &&
      !skipped &&
      !isMasked(name) &&
      !isRecording(name)
    ) {
      problems.push(`${path}: ${name} differs`);
    }
  }
  return problems;
}

const runs = await Promise.all(
  folders.map(async (folder) => {
    const files = await read(folder);
    const data = files.get('manifest.json');
    if (!data) {
      console.error(`${folder} has no manifest.json`);
      process.exit(2);
    }
    return { folder, files, manifest: JSON.parse(data.toString()) };
  }),
);

const problems = runs.flatMap(({ folder, files, manifest }) =>
  validate(folder, files, manifest),
);
if (
  !isDeepStrictEqual(
    withoutHashes(runs[0].manifest),
    withoutHashes(runs[1].manifest),
  )
) {
  problems.push('the manifests differ apart from the hashes');
}

const skipped = new Set([
  ...preConversion(runs[0].manifest),
  ...preConversion(runs[1].manifest),
]);
const [a, b] = runs.map(({ files }) => files);
const counts = {
  same: 0,
  'same without times and ids': 0,
  'same names and stable hashes of packaged files': 0,
  'recorded again': 0,
  'packaged before the conversion': 0,
};
for (const path of [...new Set([...a.keys(), ...b.keys()])].sort()) {
  if (path === 'manifest.json') continue;
  const [one, two] = [a.get(path), b.get(path)];
  const [set, kind, course] = path.split('/');
  const packageOf = kind === 'packages' && `${set}/${course}`;
  if (!one || !two) {
    problems.push(`${path} is in one run only`);
  } else if (one.equals(two)) {
    counts.same++;
  } else if (basename(path) === 'files.json') {
    const found = comparePackaged(path, one, two, skipped.has(packageOf));
    problems.push(...found);
    if (!found.length)
      counts['same names and stable hashes of packaged files']++;
  } else if (packageOf && skipped.has(packageOf)) {
    counts['packaged before the conversion']++;
  } else if (isRecording(path) && isVideo(one) && isVideo(two)) {
    counts['recorded again']++;
  } else if (isMasked(path) && mask(one.toString()) === mask(two.toString())) {
    counts['same without times and ids']++;
  } else {
    problems.push(`${path} differs`);
  }
}
for (const problem of problems) console.log(`different: ${problem}`);
console.log({
  ...counts,
  'packaged project files checked against their run': checked.count,
  different: problems.length,
});
process.exitCode = problems.length ? 1 : 0;
