import path from 'path';
import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import files from 'fs';
import AdmZip from 'adm-zip';
import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import { generateAllAuMappings } from '../commands/generateAuMappings';

/**
 * Packs the output folder. A zip file that is already there keeps its bytes
 * until the new one is complete, and a failure leaves no part of the new one.
 */
export function zipCmi5(cmi5CoursePath: string, zipPath: string) {
  const zip = new AdmZip();
  zip.addLocalFolder(cmi5CoursePath);
  files.mkdirSync(path.dirname(zipPath), { recursive: true });
  // A link at this path keeps leading to the file that is replaced.
  const target = files.existsSync(zipPath)
    ? files.realpathSync(zipPath)
    : zipPath;
  const unfinished = `${target}.${randomUUID()}.tmp`;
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
