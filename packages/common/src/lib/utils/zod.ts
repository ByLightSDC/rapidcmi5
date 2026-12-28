import { ZodError } from 'zod/v4';
import { LESSON_CONFIG_FILENAME, RC5_FILENAME } from '../courseBuilders';
import {
  CourseAU,
  CourseAuSchema,
  CourseData,
  CourseDataSchemaZod,
} from '../types';
import * as yaml from 'js-yaml';
import YAML from 'yaml';
import { migrateCourseData } from './migrations';

export function formatZodError(err: ZodError): {
  summary: string;
  issues: { path: string; message: string; code: string }[];
} {
  const issues = err.issues.map((issue) => ({
    path: issue.path.length ? issue.path.join('.') : '(root)',
    message: issue.message,
    code: issue.code,
  }));
  const summary = issues.map((i) => `  • ${i.path}: ${i.message}`).join('\n');
  return { summary, issues };
}

// Parse the course level RC5.yaml file.
export function parseCourseDataYaml(yamlText: string) {
  return parseCourseYaml(yamlText, (course) => course);
}

// Parse the course level RC5.yaml file for the editor. It also opens a course
// without an id, because the first save gives an empty id a value.
export function parseCourseDataYamlForEditor(yamlText: string) {
  return parseCourseYaml(yamlText, fillMissingCourseId);
}

// Give a course without an id the empty one. Any other id stays as it is.
export function fillMissingCourseId<Course>(course: Course): Course {
  if (typeof course !== 'object' || course === null) return course;
  const { courseId } = course as { courseId?: unknown };
  return courseId == null ? { ...course, courseId: '' } : course;
}

function parseCourseYaml(
  yamlText: string,
  prepare: (parsedYaml: unknown) => unknown,
) {
  try {
    const parsedYaml = prepare(
      yaml.load(yamlText, { schema: yaml.JSON_SCHEMA }),
    );

    const migratedYaml = migrateCourseData(parsedYaml);

    const courseContent: CourseData = CourseDataSchemaZod.parse(migratedYaml);
    return courseContent;
  } catch (err) {
    if (err instanceof ZodError) {
      const { summary, issues } = formatZodError(err);
      console.error(
        `Course config (${RC5_FILENAME}) failed schema validation:\n${summary}\n${issues}`,
      );
    }
    throw err;
  }
}

// Whether parseCourseDataYaml takes this text for a number when it has no quotes.
const readsAsNumber = (text: string) =>
  /^[-+.\w]+$/.test(text) &&
  typeof yaml.load(text, { schema: yaml.JSON_SCHEMA }) === 'number';

// Write the course level RC5.yaml file. The library that writes it takes 1_000
// for a text and leaves out the quotes, but parseCourseDataYaml uses another
// library, which takes it for a number and then refuses the course.
export function stringifyCourseDataYaml(course: CourseData) {
  const document = new YAML.Document(course);
  YAML.visit(document, {
    Scalar: (_key, scalar) => {
      if (typeof scalar.value === 'string' && readsAsNumber(scalar.value)) {
        scalar.type = 'QUOTE_DOUBLE';
      }
    },
  });
  return document.toString();
}

// Parse the lesson level config.json file.
export function parseAuConfigJson(rawContent: unknown) {
  try {
    const auContent: CourseAU = CourseAuSchema.parse(rawContent);
    return auContent;
  } catch (err) {
    if (err instanceof ZodError) {
      const { summary, issues } = formatZodError(err);
      console.error(
        `AU config (${LESSON_CONFIG_FILENAME}) failed schema validation:\n${summary}\n${issues}`,
      );
    }
    throw err;
  }
}
