import path from 'path';
import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import files from 'fs';
import AdmZip from 'adm-zip';
import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import { generateAllAuMappings } from '../commands/generateAuMappings';

/**
 * The file that a path leads to through its links, which can be missing. Only
 * the system resolves the folders of a link, because they can be links too.
 */
function fileBehindLinks(file: string) {
  // This fails for links that lead back to themselves, so the loop ends.
  files.statSync(file, { throwIfNoEntry: false });
  let target = file;
  while (files.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) {
    const leadsTo = files.readlinkSync(target);
    target = path.isAbsolute(leadsTo)
      ? leadsTo
      : `${path.dirname(target)}/${leadsTo}`;
  }
  return target;
}

/**
 * Packs the output folder. A zip file that is already there keeps its bytes
 * until the new one is complete, and a failure leaves no part of the new one.
 */
export function zipCmi5(
  cmi5CoursePath: string,
  zipPath: string,
  includeEditor = true,
) {
  const zip = new AdmZip();
  zip.addLocalFolder(
    cmi5CoursePath,
    '',
    (name) => includeEditor || !/^assets[\\/]vs(?:[\\/]|$)/.test(name),
  );
  files.mkdirSync(path.dirname(zipPath), { recursive: true });
  // A link at this path stays and leads to the new package.
  const target = fileBehindLinks(zipPath);
  // The name of the package can already be as long as the disk allows.
  const unfinished = `${path.dirname(target)}/${randomUUID()}.tmp`;
  try {
    // The zip library does not notice when the disk takes only some bytes.
    files.writeFileSync(unfinished, zip.toBuffer());
    files.chmodSync(unfinished, 0o666);
    files.renameSync(unfinished, target);
  } catch (error) {
    files.rmSync(unfinished, { force: true });
    throw error;
  }
  console.log('📦 Zipped output to: ', zipPath);
  return zipPath;
}

export async function generateTfJson(
  courseData: CourseData,
  tfJsonPath: string,
) {
  return generateAllTfJson([courseData], tfJsonPath);
}

export async function generateAllTfJson(
  coursesData: CourseData[],
  tfJsonPath: string,
) {
  console.log('🧱 Generating Terraform JSON AU mapping file...');

  const tfJson = generateAllAuMappings(coursesData);

  const tfOutputDir = path.dirname(tfJsonPath);
  await fs.mkdir(tfOutputDir, { recursive: true });
  await fs.writeFile(tfJsonPath, JSON.stringify(tfJson, null, 2));

  console.log('✅ Terraform AU mapping file written to:', tfJsonPath);
}
