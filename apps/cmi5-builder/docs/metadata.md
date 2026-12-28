# Course metadata

Pass a YAML file explicitly with `--course-meta`; the builder does not discover it automatically. `build`, `build-moodle` and `build-opendash` accept it, with or without `--convert`.

```bash
npm run cmi5-builder:run -- --args="build ./my-course ./dist/apps/cc-cmi5-player --convert --course-meta ./my-course/course_meta.yaml --zip ./cmi5.zip"
```

```yaml
courseBaseId: https://example.org/courses/greyspace
courseDescription: Greyspace engineering training.
courseTheme:
  contentWidth: large
  blockPadding: small
  light:
    palette:
      primary:
        main: '#315A96'
```

For an existing RC5 course, the builder changes these values in the `RC5.yaml` of the output:

| Field               | Value in `RC5.yaml` |
| ------------------- | ------------------- |
| `courseName`        | `courseTitle`       |
| `courseBaseId`      | `courseId`          |
| `courseDescription` | `courseDescription` |
| `courseTheme`       | `courseTheme`       |

Block names change in `cmi5.xml` and stay as they are in `RC5.yaml`. Other values and comments are kept, but the YAML layout can change. Comments inside a replaced theme are removed with it. The course folder is not changed.

`courseTheme` replaces the whole theme in `RC5.yaml` and supports the fields in [`ThemeSchema`](../../../packages/common/src/lib/types/ui/theme.ts): layout, alignment, logo paths, and light/dark MUI theme overrides. `contentWidth` accepts `none`, `small`, `medium`, or `large`.

With `--course-meta` and without `--convert`, the build stops before it changes the output when:

- `courseName`, `courseBaseId` or `courseDescription` is a list or a mapping.
- `ThemeSchema` rejects the theme, such as a number for `playerTitle`. An unknown value for `contentWidth`, `blockPadding`, `blockPaddingCustomValue`, `defaultAlignment` or `defaultActivityAlignment` is not rejected; the player ignores it.
- A palette color in `light` or `dark` is not in one of the formats `#rgb`, `#rrggbb`, `rgb()`, `rgba()`, `hsl()`, `hsla()` or `color()`. Color names such as `white` are not accepted. Put `#` colors in quotes, because YAML reads an unquoted `#` as a comment. This covers `divider` and the groups `primary`, `secondary`, `info`, `success`, `warning`, `error`, `text`, `background`, `common`, `grey` and `action`. The rest of `light` and `dark` is not checked.
- The course folder holds a link to a missing file.

Other overrides:

| Field                  | Effect                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `courseName`           | Sets the course title and the block names in `cmi5.xml`. See the lesson ids below. |
| `completionExam: true` | Adds a final “Complete” question to the last AU.                                   |
| `scenarioOverride`     | Adds a scenario slide to every AU; `uuid` and `name` set its scenario identity.    |

## Lesson ids

The id of a lesson in `cmi5.xml` is `course id/block name/lesson name`. An LMS keeps the credit of a learner under that id. When a lesson is renamed in the editor, `RC5.yaml` keeps the block and lesson part of the id it had before:

```yaml
- auName: Start
  keptId: net/intro
```

- The editor has no action that renames a block. If you change a block name by hand, every lesson in it gets a new id. To keep the credit, first add `keptId: old block/old lesson` to each lesson that has no such line. Write both names in small letters, with `_` for every other character than `a-z` and `0-9`.
- `courseName` also replaces the block part of a `keptId`. If another lesson of the course then has the same id, the renamed lesson gets the id from its name, and the build prints a warning.
- The build stops when two lessons have the same id, or when a `keptId` is not in this form. A `keptId` without a value counts as no line.
- After a merge, a lesson can have the `keptId` of another one. Only the author knows which of the two learners have taken. To keep the credit of that lesson, remove the `keptId` line from the other one, or change the name of the other one in `RC5.yaml` if it has no such line. If it has the line and its name gives the same id, do both. The other lesson then gets a new id.
- A renamed lesson keeps its key in the Terraform file, unless another lesson needs that key. When Terraform output is requested, the command stops if it cannot give every lab link in the whole file a distinct key, including links from different courses. Earlier versions could silently replace links. With the build command the course and any requested ZIP can already have been written, but the command stops before applying lab mappings.
