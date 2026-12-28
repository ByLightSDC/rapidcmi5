# Course inputs

## MkDocs conversion

Use `build <course-path> <player-dist> --convert` for a directory containing `mkdocs.yml` or `mkdocs.yaml`. The files named in `nav` must exist.

- A Markdown leaf becomes a slide.
- Its immediate named parent becomes an assignable unit (AU).
- Higher navigation labels become a block name, joined by a slash when nested.
- A leaf without a named parent uses the course title as its AU.

The builder writes `cmi5.xml` at the player distribution root and course files under `compiled_course/blocks/`. AUs sit directly in that folder; blocks are represented in `cmi5.xml`. Shared MkDocs assets go under `compiled_course/blocks/_assets/`. Only Markdown pages listed in `nav` become slides.

## Quizzes

Mark a quiz and its questions with HTML comments. MkDocs displays the original page; the builder turns the marked region into an interactive quiz and omits its answer key from the slide.

```md
<!-- rapid-cmi5:quiz id=practice title="Practice Quiz" passing-score=80 -->

<!-- rapid-cmi5:question id=q1 correct=B -->

1. **What is Greyspace?**
   A. The public Internet
   B. A synthetic Internet for training

## Answer Key

1. B

<!-- rapid-cmi5:quiz:end -->
```

Question IDs must be unique within the quiz, and each `correct` letter must match an option.

## MkDocs tabs

Consecutive `=== "Tab title"` sections become Rapid CMI5 tabs. Their Markdown and fenced code are kept. Enable `pymdownx.tabbed` in `mkdocs.yml` to render the tabs in MkDocs too.

## Existing RC5 courses

Omit `--convert` when the course directory already contains `RC5.yaml` and its referenced AU files:

```bash
npm run cmi5-builder:run -- --args="build ./my-rc5-course ./dist/apps/cc-cmi5-player --zip ./cmi5.zip"
```

The package includes `RC5.yaml`, slide files, and the `Assets` folder of each listed lesson, including unused uploads. Keep only files intended for learners in these folders. Hidden entries and links in `Assets` that lead outside the course are omitted.

The builder packs more when it cannot tell which files a lesson needs. It packs the whole lesson folder, without hidden files, when the lesson has no `dirPath`, a slide path is missing or matches several files, or the saved text of a missing slide is not text. It packs the whole course folder, without hidden files, when the lesson folder is not in the course folder.

The player resolves local links from the lesson page, even for slides in subfolders. The builder includes referenced files outside `Assets` too. Put an embedded HTML page and its supporting files together in a dedicated subfolder such as `sim/`. The builder includes that folder when a slide links to `sim/index.html`.

Light and dark theme logos, including those set with `--course-meta`, are resolved from each lesson page. A logo that is missing or lies outside the course folder is left out with a warning. A missing local reference produces a warning naming the slide and path. The builder reports how many input files it left out. Review those warnings before distributing the package.

The course directory can have any name. The output uses the course folder that the paths in `RC5.yaml` start with. A slide file that is missing causes a warning: a slide with text saved in `RC5.yaml` keeps that text, and a slide without it is empty. The build stops before it changes the output when:

- The course has slides, but none of them has a file path, or none of the files is found in its lesson folder.
- The slide paths start with different course folders.
- A slide or lesson path is absolute, starts with a drive letter or contains `..`.
- A lesson path has only spaces.
- The course folder holds a link to a missing file, a link that leads back into the course itself, or a link to the output of the build or a folder around it.

Build only courses that you trust. Except in `Assets` and for theme logos, the builder follows file system links, including those that lead outside the course folder, and copies their contents. Pages that a slide links to are packed too, also from a folder that no lesson uses.
