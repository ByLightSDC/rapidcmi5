import { Command } from 'commander';
import path from 'path';
import fs from 'fs/promises';
import YAML from 'yaml';
import { CourseMeta } from '../build/courseOverrides';
import { buildCmi5, zipOutputPath } from '../build/buildCmi5';
import { AuMappingService } from '../services/auMappingService';
import { MoodleUploadServiceV2 } from '../services/moodle/moodleUploadServiceV2';

export function registerBuildMoodle(program: Command): void {
  program
    .command('build-moodle')
    .description(
      'Build and upload course content to Moodle and create AU mappings',
    )
    .argument('<coursePath>', 'Path to the course folder')
    .argument('<distPath>', 'Path to the output dist folder')
    .argument('<endpoint>', 'moodle endpoint')
    .option(
      '--apply-au-mappings <endpoint>',
      'Create AU mappings (AU ID -> Scenario) at endpoint after the upload',
    )
    .option(
      '--course-meta <yamlPath>',
      'Path to optional YAML file to override course metadata',
    )
    .option('--zip <path>', 'Create a ZIP of the output directory')
    .option('--convert', 'convert from mkdocs')
    .action(async (coursePath, distPath, endpoint, options) => {
      const mappingEndpoint: string | undefined = options.applyAuMappings;
      const mappingJwt = process.env['JWT_DEVOPS_API'];
      const moodleWsToken = process.env['MOODLE_WS_TOKEN'];

      // This is checked before the upload, so that a course is not published
      // without the lab mappings that were asked for.
      if (mappingEndpoint !== undefined) {
        const missing = [
          !mappingEndpoint && 'an endpoint',
          !mappingJwt && 'JWT_DEVOPS_API',
          !moodleWsToken && 'MOODLE_WS_TOKEN',
        ].filter(Boolean);
        if (missing.length > 0) {
          throw new Error(
            `--apply-au-mappings needs ${missing.join(' and ')}. Nothing was built or uploaded.`,
          );
        }
      }

      console.log(`Uploading to moodle at ${endpoint}...`);

      const inputPath = path.resolve(coursePath);
      const outputPath = path.resolve(distPath);

      let overrideData;

      if (options.courseMeta) {
        try {
          const fileContents = await fs.readFile(options.courseMeta, 'utf8');
          overrideData = YAML.parse(fileContents) as CourseMeta;
          console.log('📄 Loaded override YAML:', overrideData);
        } catch (err) {
          console.error('❌ Failed to load override file:', err);
          process.exit(1);
        }
      }
      const zipPath = zipOutputPath(options.zip);
      const courseData = await buildCmi5(
        inputPath,
        outputPath,
        overrideData,
        options.convert,
        zipPath,
      );
      if (courseData === null) return;

      if (moodleWsToken) {
        console.log('📊  Uploading zip to moodle...');
        const uploader = new MoodleUploadServiceV2({
          baseUrl: endpoint,
          wstoken: moodleWsToken,
        });

        await uploader.uploadCourse({
          projectIdentifier: courseData.courseId,
          projectName: courseData.courseTitle,
          zipPath,
        });

        if (mappingEndpoint && mappingJwt) {
          console.log('📊  Generating AU mappings...');
          const auMappingService = new AuMappingService({
            baseUrl: mappingEndpoint,
            jwt: mappingJwt,
          });
          await auMappingService.resolveAllAus(courseData);
        }
      } else {
        console.log(
          `❌  No TOKEN was provided for moodleWsToken ${moodleWsToken}`,
        );
      }
    });
}
