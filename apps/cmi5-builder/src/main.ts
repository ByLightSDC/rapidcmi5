#!/usr/bin/env node
import 'dotenv/config';
import { Command } from 'commander';
import { RC5_VERSION } from '@rapid-cmi5/cmi5-build-common';
import { registerGenerateAuTerraform } from './commands/generateAuTerraform';
import { registerBuild } from './commands/build';
import { registerBuildOpendash } from './commands/buildOpendash';
import { registerBuildMoodle } from './commands/buildMoodle';

const program = new Command();

program
  .name('cmi5-builder')
  .description(
    'Generate cmi5 content from an mkdocs repo and upload to opendash',
  )
  .version(RC5_VERSION);

registerGenerateAuTerraform(program);
registerBuild(program);
registerBuildOpendash(program);
registerBuildMoodle(program);

program.parseAsync(process.argv).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Build failed');
  process.exitCode = 1;
});
