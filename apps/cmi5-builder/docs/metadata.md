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

| Field                  | Effect                                                                          |
| ---------------------- | ------------------------------------------------------------------------------- |
| `courseName`           | Sets the course title and the block names in `cmi5.xml`.                        |
| `completionExam: true` | Adds a final “Complete” question to the last AU.                                |
| `scenarioOverride`     | Adds a scenario slide to every AU; `uuid` and `name` set its scenario identity. |
