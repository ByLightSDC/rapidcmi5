# Working on RapidCMI5

This page is for everyone who changes the code, with or without an assistant. The [README](README.md) explains how to run and build the app.

## Where things are

| Folder                              | What it holds                                                                             |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| `packages/common`                   | Course format, schemas and the code that builds a course. It also runs without a browser. |
| `packages/ui`                       | Shared components, the theme, and the blocks that the editor and the player both show     |
| `packages/rapid-cmi5`               | The editor. `services` talk to storage and Git, `state` holds the open course             |
| `apps/rapid-cmi5-electron-frontend` | The editor as a web app, and the window of the desktop app                                |
| `apps/rapid-cmi5-electron`          | The main process of the desktop app                                                       |
| `apps/cc-cmi5-player`               | The player that an LMS starts                                                             |
| `apps/cmi5-builder`                 | The command line builder                                                                  |
| `apps/cc-cmi5-player-e2e`           | Browser tests of the player                                                               |
| `libs`                              | Sign-in, range access and the rules that every storage has to keep                        |
| `test/old-courses`                  | Courses that older releases wrote                                                         |

The three folders in `packages` are published to npm. Import another project through its public entry point, never by a path into it. Lint checks both rules, and which project may use which.

## What must stay true

- **Old courses keep working.** A course from an older release opens, saves and exports as before. Never edit the files in `test/old-courses`.
- **Untouched text stays as it is.** A block that the editor cannot read is saved exactly as it was, and a slide that nobody edited is not written.
- **No work is lost.** The app says "saved" only after the write has worked. A failed write is shown and leaves the edit in place.
- **Progress is never lowered.** The player does not take back a pass or a score that a learner has earned.
- **A course is not trusted.** Text, links and files of a course never run code in the app and never reach files outside of their project.
- **One home for each rule.** The schemas of the blocks are in `packages/common` only. Colours, sizes and fonts come from `packages/ui/src/lib/styles/theme`.

## Making a change

- Keep a change small and about one thing. Remove the code that it replaces.
- A fix comes with a test that fails without it. Test at the lowest level that shows the fault.
- Fix a lint, type or test finding in the code. Do not switch the rule off.
- Ask in an issue before you add a dependency.
- Comments are full sentences. They say why, not what.
- Never commit passwords, tokens, or names of internal servers. Tests use `example.com` and made-up people.
- A commit has one subject line, `type(scope): description`, of at most 72 characters.

## Checks

Run what your change touches before you open a pull request:

```bash
npx nx format:check
npx nx affected --target=lint
npx nx affected --target=test
npx tsc --noEmit -p <project>/tsconfig.lib.json   # tsconfig.app.json for an app
```

Browser tests need `npx playwright install chromium` once:

```bash
SMOKE_SUITE=editor npm run test:e2e:smoke
npm run test:e2e:player
npm run test:e2e:old-courses
```

Screens in the browser tests are found through the helpers in `apps/rapid-cmi5-electron-frontend/e2e/screens.ts`.
