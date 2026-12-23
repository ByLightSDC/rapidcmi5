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

For an existing RC5 course, the builder writes `courseName`, `courseBaseId`, `courseDescription` and `courseTheme` to the `RC5.yaml` in the output. Other values and comments are kept, but the YAML layout can change. The course folder is not changed.

`courseTheme` replaces the whole theme in `RC5.yaml` and supports the fields in [`ThemeSchema`](../../../packages/common/src/lib/types/ui/theme.ts): layout, alignment, logo paths, and light/dark MUI theme overrides. `contentWidth` accepts `none`, `small`, `medium`, or `large`. Without `--convert`, a theme with a wrong value type, such as a number for `playerTitle`, stops the build.

Other overrides:

| Field                  | Effect                                                                          |
| ---------------------- | ------------------------------------------------------------------------------- |
| `courseName`           | Sets the course title and block names.                                          |
| `completionExam: true` | Adds a final “Complete” question to the last AU.                                |
| `scenarioOverride`     | Adds a scenario slide to every AU; `uuid` and `name` set its scenario identity. |
