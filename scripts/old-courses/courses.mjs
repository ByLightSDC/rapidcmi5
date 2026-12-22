import * as slides from './slides.mjs';

const form = (name, options = {}) => ({
  form: name,
  route: 'form',
  ...options,
});

/** The hosts that write courses: the desktop release and its web build. */
export const knownHosts = ['0.28.0', '0.28.0-web'];

/**
 * The courses, in the order they are made. Courses with the same `project`
 * share one project folder. `in` lists the hosts that write a course.
 */
const courses = [
  {
    name: 'blocks',
    project: 'fixtures',
    purpose:
      'Every kind of block and text, with its options, on a slide of its own.',
    in: ['0.28.0', '0.28.0-web'],
    lessons: [
      {
        name: 'Text',
        slides: [
          ...slides.text,
          form('toolbar'),
          form('blockTypes'),
          form('colours'),
          form('language'),
          form('textEffects'),
          form('link'),
          form('code'),
          form('mermaid'),
          form('table'),
        ],
      },
      {
        name: 'Containers',
        // The picture is for the quotes.
        images: ['portrait.png'],
        slides: [
          ...slides.containers,
          form('accordion'),
          form('tabs'),
          form('steps'),
          form('grid'),
          form('layoutBox'),
          form('admonitions'),
          form('admonitionOptions'),
          form('quotes'),
          form('statements'),
        ],
      },
    ],
  },
  {
    name: 'quizzes',
    project: 'fixtures',
    purpose:
      'The question types, grading, shuffled and fixed answers, move on rules, capture the flag and the code activity of the release.',
    in: ['0.28.0'],
    lessons: [
      {
        name: 'Quizzes',
        moveOn: 'passed',
        slides: [
          ...slides.quizzes,
          form('quiz'),
          form('captureTheFlag'),
          form('codeRunner'),
        ],
      },
    ],
  },
  {
    name: 'media',
    project: 'fixtures',
    purpose:
      'Uploaded images, labels, video, audio, captions and downloads, with a file name that has spaces.',
    in: ['0.28.0', '0.28.0-web'],
    lessons: [
      {
        name: 'Media',
        slides: [
          form('image'),
          form('imageLabels'),
          form('video'),
          form('audio'),
          form('youtube'),
          form('download'),
          ...slides.media,
        ],
      },
    ],
  },
  {
    name: 'animations',
    project: 'fixtures',
    purpose:
      'Each entrance, exit, trigger and direction, and front matter with other keys.',
    in: ['0.28.0'],
    lessons: [
      {
        name: 'Animations',
        slides: [...slides.animations, form('animation')],
      },
    ],
  },
  {
    name: 'nested',
    project: 'fixtures',
    purpose:
      'Blocks inside tabs, accordions, grids and steps, tables with code in the cells and one long slide.',
    in: ['0.28.0', '0.28.0-web'],
    lessons: [
      {
        name: 'Nested',
        images: ['pattern.png'],
        look: { width: 'M', padding: 'S', text: 'Center', activities: 'Right' },
        slides: slides.nested,
      },
    ],
  },
  {
    name: 'lab',
    project: 'fixtures',
    purpose:
      'Scenarios and a team exercise that were filled in by hand, without a connection.',
    in: ['0.28.0'],
    lessons: [
      {
        name: 'Lab',
        slides: [...slides.lab, form('scenario')],
      },
      // The newest release allows one scenario in a lesson.
      { name: 'Team', slides: [form('teamExercise')] },
    ],
  },
  {
    name: 'odd-text',
    project: 'fixtures',
    purpose:
      'Quotes, escapes, unknown directives, reference links, text saved as it was typed and an activity that is stored as a paragraph.',
    in: ['0.28.0'],
    lessons: [{ name: 'Odd text', slides: slides.oddText }],
  },
  ...['one', 'two'].map((name) => ({
    name: `twin-${name}`,
    project: 'twins',
    purpose:
      'One of two courses in the same project whose lesson and slides have the same names.',
    in: ['0.28.0', '0.28.0-web'],
    lessons: [
      { name: 'Start', images: ['pattern.png'], slides: slides.twin(name) },
    ],
  })),
  {
    name: 'windows-lines',
    project: 'windows',
    purpose:
      'Slides with Windows line endings, as Git writes them there. Saving the second slide again also gave the third slide and RC5.yaml plain line endings.',
    in: ['0.28.0'],
    lessons: [
      {
        name: 'Lines',
        slides: [slides.text[0], slides.text[1], slides.containers[2]],
      },
    ],
    windowsLines: true,
  },
];

/** The courses that a host writes. */
export const coursesFor = (host) =>
  courses.filter((course) => course.in.includes(host));

/** The folder name that the editors give a lesson. */
export const slug = (name) => name.toLowerCase().replace(/ /g, '-');

/** The definition of a slide of a course, by its lesson folder and number. */
export const slideAt = (course, lesson, slide) =>
  course.lessons.find((entry) => slug(entry.name) === lesson)?.slides[
    slide - 1
  ];
