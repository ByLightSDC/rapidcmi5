# Uploads and mappings

Build the player first with `npm run cmi5-player`. The examples below use `npm run cmi5-builder:run`, which builds the CLI before each invocation.

## OpenDash

Set both `JWT_OPENDASH` and `JWT_DEVOPS_API`; the upload command checks for both. Use `--convert` for MkDocs input.

```bash
npm run cmi5-builder:run -- --args="build-opendash ./my-course ./dist/apps/cc-cmi5-player https://dash.example.test --convert --zip ./cmi5.zip"
```

Add `--apply-au-mappings https://api.example.test` to create AU mappings. Add `--use-real-auid` for an OpenDash endpoint that accepts the generated AU ID.

## Moodle

Set `MOODLE_WS_TOKEN` for the Moodle web service used to upload CMI5 courses. Pass `--convert` to build a MkDocs course and upload the resulting ZIP in one command. Omit it for an existing RC5 course. You can also pass `--course-meta` to override course metadata before upload.

```bash
npm run cmi5-builder:run -- --args="build-moodle ./my-course ./dist/apps/cc-cmi5-player https://moodle.example.test --convert --zip ./cmi5.zip"
```

Add `--apply-au-mappings https://api.example.test` to create AU mappings after the upload. It uses the lesson ids of `cmi5.xml` and needs `JWT_DEVOPS_API`. Without that variable or `MOODLE_WS_TOKEN` the command stops before it builds or uploads anything.

## Failed mappings

With `build`, `build-opendash` and `build-moodle`, a lesson that cannot be mapped does not stop the lessons after it. The command then lists every failed lesson and ends with exit code 1. The built or uploaded course stays in place, and the command can be run again: a mapping that exists is changed only when its lab is another one. `build-moodle` then deploys the course again with the next version number. `build-opendash` without `--use-real-auid` then adds a second set of mappings under the address of the uploaded course and does not repair the first set.

## Terraform AU mapping file

For one course, add `--generate-tf ./au_mapping.tf.json` to `build`. For a directory of existing RC5 courses:

```bash
npm run cmi5-builder:run -- --args="generate-au-terraform ./courses ./au_mapping.tf.json"
```
