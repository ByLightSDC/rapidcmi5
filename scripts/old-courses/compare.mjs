/**
 * Compares two runs of the generator. The old editors write the time and
 * random ids into a course, so these are replaced before the comparison.
 * Usage: node scripts/old-courses/compare.mjs <first folder> <second folder>
 */
import { readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';

const [first, second] = process.argv.slice(2);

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

const [a, b] = await Promise.all([read(first), read(second)]);
const counts = {
  same: 0,
  'same without times and ids': 0,
  'same names of packaged files': 0,
  'recorded again': 0,
  different: 0,
};
for (const path of [...new Set([...a.keys(), ...b.keys()])].sort()) {
  // The manifest holds hashes, which differ whenever a masked value does.
  if (path === 'manifest.json') continue;
  const [one, two] = [a.get(path), b.get(path)];
  if (one && two && one.equals(two)) counts.same++;
  else if (one && two && path.endsWith('/files.json')) {
    // Only the names can be compared here, for the same reason.
    const names = (data) => Object.keys(JSON.parse(data)).join();
    if (names(one) === names(two)) counts['same names of packaged files']++;
    else {
      counts.different++;
      console.log(`different: ${path}`);
    }
  } else if (one && two && path.endsWith('/clip.webm')) {
    // The clip is recorded again in each run.
    counts['recorded again']++;
  } else if (
    one &&
    two &&
    !['.png', '.wav', '.pdf'].includes(extname(path)) &&
    mask(one.toString()) === mask(two.toString())
  ) {
    counts['same without times and ids']++;
  } else {
    counts.different++;
    console.log(`different: ${path}`);
  }
}
console.log(counts);
process.exitCode = counts.different ? 1 : 0;
