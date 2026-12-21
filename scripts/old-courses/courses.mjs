import * as slides from './slides.mjs';

const form = (name, options = {}) => ({
  form: name,
  route: 'form',
  ...options,
});

/** The hosts that write courses: three desktop releases and one web build. */
export const knownHosts = ['0.28.0', '0.28.0-web', '0.16.0', '0.11.0'];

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
    in: ['0.28.0', '0.28.0-web', '0.16.0', '0.11.0'],
    lessons: [
      {
        name: 'Text',
        slides: [
          ...slides.text,
          form('toolbar'),
          form('blockTypes'),
          form('colours'),
          form('language', { since: '0.28.0' }),
          form('textEffects'),
          form('link'),
          form('code'),
          form('mermaid', { since: '0.28.0' }),
          form('table'),
        ],
      },
      {
        name: 'Containers',
        // The picture is for the quotes, which the oldest release lacks.
        images: [{ file: 'portrait.png', since: '0.16.0' }],
        slides: [
          ...slides.containers,
          form('accordion'),
          form('tabs'),
          form('steps'),
          form('grid'),
          form('layoutBox'),
          form('admonitions'),
          form('admonitionOptions'),
          form('quotes', { since: '0.16.0' }),
          form('statements', { since: '0.16.0' }),
        ],
      },
    ],
  },
  {
    name: 'quizzes',
    project: 'fixtures',
    purpose:
      'The question types, grading, shuffled and fixed answers, move on rules, capture the flag and the code activity of the release.',
    in: ['0.28.0', '0.16.0', '0.11.0'],
    lessons: [
      {
        name: 'Quizzes',
        moveOn: 'passed',
        slides: [
          ...slides.quizzes,
          form('quiz'),
          form('captureTheFlag'),
          form('codeRunner', { since: '0.16.0' }),
        ],
      },
    ],
  },
  {
    name: 'media',
    project: 'fixtures',
    purpose:
      'Uploaded images, labels, video, audio, captions and downloads, with a file name that has spaces.',
    notes: {
      '0.16.0':
        'Captions on the video only. Audio captions and transcripts came in a later release.',
      '0.11.0':
        'No captions. This release cannot attach them, so no slide points to one.',
    },
    in: ['0.28.0', '0.28.0-web', '0.16.0', '0.11.0'],
    lessons: [
      {
        name: 'Media',
        slides: [
          form('image'),
          form('imageLabels'),
          form('video'),
          form('audio'),
          form('youtube', { since: '0.16.0' }),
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
    notes: {
      '0.16.0':
        'The form slide holds four more animations than it has targets. The release copied them from the slide before when the animation was added. They are kept as written.',
    },
    in: ['0.28.0', '0.16.0', '0.11.0'],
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
    in: ['0.28.0', '0.28.0-web', '0.16.0', '0.11.0'],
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
    name: 'lesson-themes',
    project: 'fixtures',
    purpose:
      'Two lessons that look different, from the releases that stored a theme for each lesson.',
    in: ['0.16.0', '0.11.0'],
    lessons: [
      {
        name: 'Narrow View',
        look: { width: 'S', padding: 'L', text: 'Center', activities: 'Left' },
        slides: slides.themed('narrow'),
      },
      {
        name: 'Wide View',
        look: { width: 'L', padding: 'S', text: 'Right', activities: 'Right' },
        slides: slides.themed('wide'),
      },
    ],
  },
  {
    name: 'lab',
    project: 'fixtures',
    purpose:
      'Scenarios and a team exercise that were filled in by hand, without a connection.',
    in: ['0.28.0', '0.16.0', '0.11.0'],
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
  {
    name: 'never-saved',
    project: 'untouched',
    purpose:
      'A course that was created and then left alone, so it lacks the fields that the first save adds.',
    in: ['0.11.0'],
    lessons: [{ name: 'First Lesson', slides: [] }],
    neverSaved: true,
  },
];

const number = (version) =>
  version.split('.').reduce((sum, part) => sum * 1000 + Number(part), 0);

/** The courses that a host writes, without the slides its release lacks. */
export function coursesFor(host) {
  const version = number(host.replace('-web', ''));
  const fits = ({ since, until }) =>
    (!since || version >= number(since)) &&
    (!until || version <= number(until));
  return courses
    .filter((course) => course.in.includes(host))
    .map((course) => ({
      ...course,
      lessons: course.lessons.map((lesson) => ({
        ...lesson,
        images: lesson.images
          ?.map((image) =>
            typeof image === 'string' ? { file: image } : image,
          )
          .filter(fits)
          .map(({ file }) => file),
        slides: lesson.slides.filter(fits),
      })),
    }));
}

/** The folder name that the editors give a lesson. */
export const slug = (name) => name.toLowerCase().replace(/ /g, '-');

/** The definition of a slide of a course, by its lesson folder and number. */
export const slideAt = (course, lesson, slide) =>
  course.lessons.find((entry) => slug(entry.name) === lesson)?.slides[
    slide - 1
  ];
