# Courses from old releases

These courses were written by the course editor of release v0.28.0. They show
whether a newer version still opens, saves and exports them. All text is
invented.

**Do not edit or reformat these files.** They are only useful as long as they
are what the release wrote. `.gitattributes` and `.prettierignore` keep the
tools away from them.

## What is here

| Folder         | Written by                                                   |
| -------------- | ------------------------------------------------------------ |
| `v0.28.0/`     | the released desktop app                                     |
| `v0.28.0-web/` | the editor built from the tag, in Chrome, in browser storage |

- `projects/<project>/<course>/` is the course as it was on disk, without Git.
- `packages/<course>/` belongs to the exported package. It holds the files that
  the release generated (`cmi5.xml`, `UCC_Schema.json` and each `config.json`)
  and `files.json`, the SHA-256 of every file in the package. The player is left
  out because it is large and the same in every package.
- `manifest.json` says what each course is for, and gives the SHA-256 of every
  file and how each slide was made:

  - `form`: with the toolbar, the block library and the forms
  - `saved`: typed as Markdown, shown as rich text, changed and saved, so the
    editor wrote the text
  - `source`: typed as Markdown and saved from there. The file holds the typed
    bytes exactly, which the generator checks, except where the release
    rewrites a part of the slide on save. The release writes the keys of an
    animation in its own order, so the slide with an animation in a container
    gives the bytes the release stores, and those are checked instead.

  A slide that the current editor is expected not to open has `expected`,
  which says why. A slide whose line endings were changed after the save also
  has `lineEndings`. Each set lists its courses. For `windows-lines`, `package`
  says whether the export after the last save changed the project. A package
  marked `pre-conversion` was built from the files as they were before that
  change.

## What the forms drove

The forms drove one setting of most blocks, not every option. `forms` in the
manifest lists what each form step set, for example two of the text effects,
a grid of three columns, one quote layout and one animation. The other options
appear only where a `saved` or `source` slide has them, so the set does not
show that the forms wrote every option. Some cases that the editor loses when
it saves are kept as `source` slides in `nested`: table cells with a line break
or an image, linked images with addresses that need escaping and an animation
inside a container.

Every slide must parse as MDX in the current editor, except the one in
`nested` that holds a table as the release writes it. Its table writer puts out
a line break or an image in a cell as `<br>` or `<img>` without a closing
slash, which the current editor cannot parse, so real old courses can hold such
tables. That slide is marked as an expected import failure.

## Make them again

This needs Linux with `bwrap`, a display, Chrome, Node 22 and the modules of
this repository installed. The generator stops when it runs on another Node
major version, or when the `node` on `PATH`, which runs the hosts, has one. The window of the desktop app opens while it runs;
Chrome runs without one. The release runs without a network and with an empty
home folder, but it can reach the display and X authorization, the system
folders and the graphics devices, and its browsers run without their own
sandbox. Run only the release from this project's releases page, and use a work
folder that can be thrown away.

Chrome asks the person before a page may write to a folder, and a script cannot
answer that. The web host therefore gets a folder in the private storage of the
browser, which has the same interface, and its files are copied out at the end.

1. Download the v0.28.0 AppImage from the releases page and unpack it with
   `--appimage-extract`.

   The v0.28.0 Linux x64 release ships Electron 39.8.10 and node-pty 1.1.0.
   Its main process loads the terminal module
   `resources/app.asar.unpacked/node_modules/node-pty/build/Release/pty.node`
   before it opens a window, and that module needs glibc 2.42, the highest
   symbol version it uses. On an older glibc these fixtures were made with the
   official files and only that module replaced by a build whose highest
   glibc symbol version is 2.34. The editor in `app.asar` is unchanged, and
   the fixture generator does not use the terminal.

   | `pty.node` build  | SHA-256                                                            |
   | ----------------- | ------------------------------------------------------------------ |
   | Official          | `4fa08e2b4dea179483a119f5cd8cc683e516582531e358af68fec55c6f832784` |
   | Used for fixtures | `b9d2d6d8d52a28450d66103254908463531b52d454b3b546ddae939a27a0f7f8` |

2. For the web host, build the player and then `rapid-cmi5-electron-frontend`
   from the `v0.28.0` tag, which must be available locally. Keep that build
   to make every web run you want to compare, as the next section explains.
3. Run the generator:

   ```sh
   node scripts/old-courses/generate.mjs <work folder> <output folder> \
     0.28.0=<app folder> 0.28.0-web=<built editor> \
     --compare <private course>
   ```

The generator checks its inputs before it removes anything and refuses to
refresh only one of the sets. It writes the new set beside the output and
replaces the output only when every check passed. The old output is moved to a
new folder outside every Git checkout, normally in the system temporary folder,
and when there is none it stops, so set `TMPDIR` to a folder outside any
checkout on the same disk. Each course is read with the
reader of the editor, which must find every quiz, and each local file that a
slide refers to must be in the project and in the package.

The editor puts the time and random ids into courses, images and animations,
so a second run is not byte for byte the same.
`scripts/old-courses/compare.mjs` checks each run against its manifest and then
compares them. Only the times, ids and node keys in the course files, and the
recorded video, may differ.

Two web runs compare clean only when both used the same built player. Each
build of the player writes the time of the build as `buildTimestamp` into its
`player-manifest.json`, so a fresh build from the same tag changes one hash in
the `files.json` of every web package. The comparison still checks those
hashes, because they also catch a change to the version or the file list of
the player.

`scripts/old-courses/check.mjs` fails when the set holds a real name, an
address or email domain outside the known examples, a secret, or an IP address.
It looks for text from a private course only when it is given that course with
`--compare`. `node scripts/old-courses/check.test.mjs` shows what it finds, and
`npx eslint scripts/old-courses` lints the scripts.

## Media

The images, sound, video and documents were made by
`scripts/old-courses/media.mjs`. They are dedicated to the public domain
([CC0](https://creativecommons.org/publicdomain/zero/1.0/)).
