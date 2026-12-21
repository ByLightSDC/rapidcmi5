import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * Courses with faults that the old editors do not let an author save. They are
 * written by hand, so they say nothing about compatibility. A reader of courses
 * has to survive them.
 */
const lesson = (name, folder, slides) => ({ name, folder, slides });

const config = (course, lessons) => `blocks:
  - blockName: ${course}
    aus:
${lessons
  .map(
    ({ name, folder, slides }) => `      - auName: ${name}
        dirPath: ${course}/${folder}
        slides:
${slides
  .map(
    (title, index) => `          - slideTitle: ${title}
            filepath: ${course}/${folder}/slide-${index + 1}.md
            content: ""`,
  )
  .join('\n')}
        teamSSOEnabled: false
        ksats: []`,
  )
  .join('\n')}
    blockDescription: ""
courseId: https://example.com/courses/${course}
courseTitle: ${course}
courseDescription: Invented course ${course}.
rc5Version: 0.28.0
`;

const faults = {
  'Bad front matter':
    '---\nanimations: [unclosed\n  key: : value\n---\n\n# Bad front matter\n\nText.\n',
  'Unclosed block':
    '# Unclosed block\n\n:::tip{title="Never closed"}\nText in the box.\n\n## Heading after it\n\nText.\n',
  'Invalid activity':
    '# Invalid activity\n\n:::quiz\n```json\n{ "cmi5QuizId": "broken", "questions": [ }\n```\n:::\n\nText after it.\n',
  'Unknown activity fields':
    '# Unknown activity fields\n\n:::quiz\n```json\n{ "questions": [{ "type": "essay" }] }\n```\n:::\n',
  'Missing image':
    '# Missing image\n\n<img alt="Not there" id="missing" src="./Assets/Images/not-there.png" />\n\n![Also not there](./Assets/Images/gone.png)\n',
  'Open HTML': '# Open HTML\n\nA line<br>break and an <b>open tag.\n\nText.\n',
};

const titles = Object.keys(faults);

const courses = {
  'broken-slides': {
    purpose: 'One fault on each slide. The other slides must stay readable.',
    lessons: [lesson('Faults', 'faults', titles)],
    slides: Object.fromEntries(
      titles.map((title, index) => [
        `faults/slide-${index + 1}.md`,
        faults[title],
      ]),
    ),
  },
  'missing-slide': {
    purpose: 'RC5.yaml names a second slide that has no file.',
    lessons: [lesson('Start', 'start', ['Slide 1', 'Slide 2'])],
    slides: { 'start/slide-1.md': '# Here\n\nThe next slide has no file.\n' },
  },
  'same-lesson-id': {
    purpose: 'Two lessons with the same name, which get the same cmi5 id.',
    lessons: [
      lesson('Start', 'start', ['Slide 1']),
      lesson('Start', 'start-copy', ['Slide 1']),
    ],
    slides: {
      'start/slide-1.md': '# First\n\nThe first lesson.\n',
      'start-copy/slide-1.md': '# Second\n\nThe second lesson.\n',
    },
  },
};

/** Writes the courses and returns their entry for the manifest. */
export async function writeBroken(folder) {
  const root = join(folder, 'broken');
  await rm(root, { recursive: true, force: true });
  for (const [name, { lessons, slides }] of Object.entries(courses)) {
    const files = { 'RC5.yaml': config(name, lessons), ...slides };
    for (const [path, text] of Object.entries(files)) {
      const target = join(root, name, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, text);
    }
  }
  return {
    host: 'written by hand',
    courses: Object.fromEntries(
      Object.entries(courses).map(([name, { purpose }]) => [name, { purpose }]),
    ),
  };
}
