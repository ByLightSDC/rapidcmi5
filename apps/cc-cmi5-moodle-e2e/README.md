# Moodle player tests

These Playwright tests launch the package currently in Moodle. The default run covers content, navigation and a basic quiz. Run the longer scoring checks and real labs separately. Each CLI run resets the test learner's registration across **all lessons in the activity**. Keep the reports private.

**Running the existing shared course?** Use the test commands below with the current site, course, activity and bot settings. Coordinate the reset with teammates first. Every reset prints the site, course, activity, bot name and verified user ID. A test-only run needs no project ID or upload permission. The suite refuses the shared course or activity for builds and uploads.

## Set up a separate destination for v1

Ask a teammate with access to the Moodle test course repository for the editor project. Make a copy with a new course ID. Ask the Moodle administrator for an empty dedicated course and an enrolled test learner. The first upload creates the activity. Three identifiers must differ from the shared course.

| Setting              | Source                                                                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MOODLE_PROJECT_ID`  | The new course's `courseId` IRI in `RC5.yaml`, also the course ID in `cmi5.xml`. The plugin uses this to update the course bank. Renaming a copy keeps its ID. |
| `MOODLE_COURSE_ID`   | The dedicated Moodle course container, from `course/view.php?id=…`.                                                                                            |
| `MOODLE_ACTIVITY_ID` | Leave empty for the first upload. Then use the printed module ID from `mod/cmi5/view.php?id=…`.                                                                |

Use the repository root's ignored `.env.local` or supply settings through the process environment. Put `MOODLE_BASE_URL`, `MOODLE_COURSE_ID` and `MOODLE_ACTIVITY_ID` in that file if it exists. For builds and uploads, add `MOODLE_PROJECT_ID` and any section override there too. Conflicting target settings stop the run. Use the HTTPS origin without a path. Local Moodle can also use HTTP on `localhost` or `127.0.0.1`.

- Ask the Moodle administrator for `MOODLE_BOT_USER`, `MOODLE_BOT_PASS`, `MOODLE_BOT_USER_ID` and `MOODLE_RESET_WS_TOKEN`. Reset requires both `core_user_get_users_by_field` and `mod_cmi5_reset_registration_state`. The suite always looks up the bot by name. If you supply the optional numeric ID, it must match.
- Uploads need `MOODLE_WS_TOKEN` with draft upload, `local_rapidcmi5_list_projects`, `local_rapidcmi5_get_project` and `local_rapidcmi5_deploy_package` permissions. This token can also handle resets if granted both functions. Optional settings are `MOODLE_SECTION_ID` and `MOODLE_ACTIVITY_NAME`.
- For labs, get `NX_PUBLIC_DEVOPS_API_URL`, `NX_PUBLIC_KEYCLOAK_URL`, `NX_PUBLIC_KEYCLOAK_REALM`, `NX_PUBLIC_KEYCLOAK_CLIENT_ID`, `KEYCLOAK_BOT_USER`, `KEYCLOAK_BOT_PASS`, `E2E_CLASS_SCENARIO_UUID`, `E2E_TEAM_SCENARIO_UUID` and `E2E_TEAM_SCENARIO_NAME` from the lab administrator. Use a dedicated team name with no other deployments. The lab bot needs deployment and team access. The player configuration in the zip must point to the same services. Optional overrides are `KEYCLOAK_LOGIN_USERNAME`, `RANGEOS_API_JWT` and `SCENARIO_READY_TIMEOUT_MS`.

## Build and upload

Run from the repository root with the workspace dependencies and Playwright Chromium installed.

```sh
npm run e2e -- --course /path/to/course --no-test
```

Point to the folder containing `RC5.yaml`. The command builds the production player and CLI, stages a copy under `dist/moodle-*/player` and packages `course.zip` beside it. The folder and zip must match the configured IRI.

Check the site, course, section, IRI, project and activity before typing **yes**. The script lists projects and checks every deployment of a matching project. It generates a new version label. A manual `--version` on the upload script must be new and at most 64 characters.

- **First upload.** Leave `MOODLE_ACTIVITY_ID` empty. Confirm creation of the project and activity in the dedicated course. A project with no deployments needs only the activity. The command ends after upload. After the first upload, change the Moodle activity’s launch method from **New window** to **Embedded (iframe)** once. Save the setting, set `MOODLE_ACTIVITY_ID` to the printed module ID and run tests separately.
- **Updates.** Every deployment must match the configured course and activity. If Moodle cannot find the project, check `MOODLE_PROJECT_ID` before proceeding. Check the returned module ID after upload. A failed or unexpected result stops the tests but may already have changed Moodle.

On updates, omit `--no-test` to be prompted to run the tests. `--yes` accepts ordinary defaults and `--all` selects the editor build, upload and test steps. Both still require explicit upload confirmation.

For an editor export, run `npm run build:player-for-editor`, export the course with that player, then run `npm run upload:moodle -- --zip /path/to/course.zip`. The guided `npm run e2e` also supports `--build`, `--upload`, `--zip` and `--config`.

## Choose a run

```sh
npx nx e2e cc-cmi5-moodle-e2e --configuration=chromium --skip-nx-cache
npx nx e2e cc-cmi5-moodle-e2e --configuration=threshold --skip-nx-cache
npx nx e2e cc-cmi5-moodle-e2e --configuration=scenario --skip-nx-cache
npx nx e2e-report cc-cmi5-moodle-e2e
```

Tests and resets require `MOODLE_ACTIVITY_ID`. The default and `chromium-ui` exclude lab and threshold tests. Run one configuration at a time. Browser tracing pauses during sign-in. Lesson traces omit screenshots and network snapshots. Video is off to avoid recording sign-in forms. Keep failure screenshots and reports private. Save the report and inspect learner records before starting another. For shorter runs use `content` or `quizzes`. For debugging use `chromium-debug` or `scenario-debug`. The Playwright extension may omit global setup. The CLI fails if it cannot resolve the learner or perform the reset. Some LMS setups keep xAPI state after a registration reset. Use a fresh learner for first attempts.

| Configuration | Exact lesson titles and contents                                                                                                                                                                                                                                                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chromium`    | `Media:Basic` with image, video and audio slides in order. `Components:Basic` with tabs, accordion, statements, grid, quote and table. `Components:Mermaid` with flowchart, sequence, hidden tab and invalid example. `Quiz:Basic` with the single free response question “What color is blue” and exact answer “blue”. Keep the fixture text in the specs. |
| `threshold`   | `Quiz:Threshold` with 23 ordered, graded free responses. Each accepts “blue” exactly. Require a pass at 70%. `Quiz:Ungraded` adds a final ungraded free response. Allow revising submitted answers. The tests read saved activity scores and unit completion from the LMS on relaunch. Check the Moodle gradebook separately.                               |
| `scenario`    | `Scenario:Individual` with a VM, autograders and an unlocked second content slide. `Scenario:Class` with a separate VM lab and class prompt. `Scenario:Team` with a team console block and team sign-on. Map the individual and class lessons to their own templates before running.                                                                        |

## After a run

The class and team jobs each request one deployment with deletion scheduled after 30 minutes. Check the printed template, class, job and deletion time even after a failure. The individual launch can assign an existing lab or start one. The suite prints the returned range and scenario IDs and checks the assignment again on resume. Closing the browser or resetting Moodle does not delete a lab.

Check the lab dashboard with the administrator. End only deployments confirmed as created by this run. If interrupted before an ID appears, use the dedicated learner, activity, lesson and launch time to trace the request. Verify scheduled deletion before repeating the team run. Use `npm run reset:moodle` only to clear this learner's activity registration. The course, package history, draft files and local build outputs have separate lifetimes.

## Troubleshooting

| Symptom                                                       | Check                                                                                                                                                                               |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing setting or failed login                               | Check the repository root settings, site availability and bot credentials with the administrator.                                                                                   |
| Blank frame                                                   | Confirm embedded launch and rebuild the zip with the production player. A development build may lack `vendor.js`.                                                                   |
| Old player or unexpected lessons                              | Check the activity URL, project version and last successful upload. Building alone leaves Moodle unchanged.                                                                         |
| Lab skips to the end or tests only pass separately            | Look for the reset output. Run from the CLI if the extension skipped setup. Ask about retained xAPI state or use a fresh learner.                                                   |
| Team name in use or lab never ready                           | Check the printed class, end time, last job message, access and capacity with the lab administrator before retrying.                                                                |
| Project lookup fails or deployment returns a different module | Check service permissions, course ownership and the returned course, status and module ID against the embedded activity. Verify what changed before adjusting settings or retrying. |
