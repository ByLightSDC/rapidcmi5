# Courses from old releases

These courses were written by the course editors of old releases. They show
whether a newer version still opens, saves and exports them. All text is
invented.

**Do not edit or reformat these files.** They are only useful as long as they
are what the old release wrote. `.gitattributes` and `.prettierignore` keep the
tools away from them.

## What is here

| Folder         | Written by                                                       |
| -------------- | ---------------------------------------------------------------- |
| `v0.28.0/`     | the released desktop app                                         |
| `v0.28.0-web/` | the editor built from the tag, in Chrome, in browser storage     |
| `v0.16.0/`     | the released desktop app, the last with a theme for each lesson  |
| `v0.11.0/`     | the released desktop app, the last with the `jobe` activity      |
| `broken/`      | hand, because the old editors do not save such courses           |

- `projects/<project>/<course>/` is the course as it was on disk, without Git.
- `packages/<course>/` belongs to the exported package. It holds the files that
  the release generated (`cmi5.xml`, `UCC_Schema.json` and each `config.json`)
  and `files.json`, the SHA-256 of every file in the package. The player is left
  out because it is large and the same in every package.
- `manifest.json` says what each course is for, and gives the SHA-256 of every
  file and how each slide was made:
  - `form`: with the toolbar, the block library and the forms
  - `saved`: typed as Markdown, shown as rich text, changed and saved, so the old
    editor wrote the text
  - `source`: typed as Markdown and saved from there

The `broken` courses test that a fault does not break the rest. They say nothing
about compatibility.

## Make them again

This needs Linux with `bwrap`, a display and Chrome. The windows of the desktop
apps open while it runs; Chrome runs without one. The old releases run without
a network and with an empty home folder.

Chrome asks the person before a page may write to a folder, and a script cannot
answer that. The web host therefore gets a folder in the private storage of the
browser, which has the same interface, and its files are copied out at the end.

1. Download the AppImage of each release from the releases page and unpack it
   with `--appimage-extract`.
2. For the web host, build the player and then `rapid-cmi5-electron-frontend`
   from the `v0.28.0` tag.
3. Run the generator:

   ```sh
   node scripts/old-courses/generate.mjs <work folder> <output folder> \
     0.28.0=<app folder> 0.28.0-web=<built editor> \
     0.16.0=<app folder> 0.11.0=<app folder>
   ```

The old editors put the time and random ids into courses, images and
animations, so a second run is not byte for byte the same.
`scripts/old-courses/compare.mjs` compares two runs without these values.
`scripts/old-courses/check.mjs` fails when the set holds a real name, a host, a
secret or text from a private course.

## Media

The images, sound, video and documents were made by
`scripts/old-courses/media.mjs`. They are dedicated to the public domain
([CC0](https://creativecommons.org/publicdomain/zero/1.0/)).
