// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { CourseData } from '../types';
import { generateCmi5Xml } from './generateCmi5Xml';

const PLAIN_VALUES = {
  courseId: 'https://example.test/course',
  courseTitle: 'Sample course',
  courseDescription: 'A sample course',
  blockName: 'Week 1',
  blockDescription: 'First week',
  auName: 'Intro',
  dirPath: 'sample/intro',
  moveOn: 'Passed',
};
type Field = keyof typeof PLAIN_VALUES;

/** A course as it is read from a file, where nothing checks the values. */
function makeCourse(changes: Partial<Record<Field, unknown>> = {}): CourseData {
  const values = { ...PLAIN_VALUES, ...changes };
  return JSON.parse(
    JSON.stringify({
      courseId: values.courseId,
      courseTitle: values.courseTitle,
      courseDescription: values.courseDescription,
      blocks: [
        {
          blockName: values.blockName,
          blockDescription: values.blockDescription,
          aus: [
            {
              auName: values.auName,
              dirPath: values.dirPath,
              moveOn: values.moveOn,
              slides: [],
            },
            { auName: 'Last lesson', dirPath: 'sample/last', slides: [] },
          ],
        },
      ],
    }),
  );
}

function parseManifest(xml: string): Document {
  const manifest = new DOMParser().parseFromString(xml, 'application/xml');
  expect(manifest.querySelector('parsererror')?.textContent).toBeUndefined();
  return manifest;
}

const listElements = (manifest: Document) =>
  [...manifest.querySelectorAll('*')].map(({ tagName }) => tagName);

const text = (selector: string) => (manifest: Document) =>
  manifest.querySelector(selector)?.textContent;

const attribute = (selector: string, name: string) => (manifest: Document) =>
  manifest.querySelector(selector)?.getAttribute(name);

/** Writes a folder without a percent sign as its link has it. */
const asLink = (folder: string) =>
  folder.replaceAll('#', '%23').replaceAll('?', '%3F');

const TEXT_FIELDS: [
  Field,
  (manifest: Document) => string | null | undefined,
  (value: string) => string,
][] = [
  ['courseTitle', text('course > title > langstring'), (value) => value],
  [
    'courseDescription',
    text('course > description > langstring'),
    (value) => value,
  ],
  ['blockName', text('block > title > langstring'), (value) => value],
  [
    'blockDescription',
    text('block > description > langstring'),
    (value) => `\n${' '.repeat(24)}${value}\n${' '.repeat(20)}`,
  ],
  ['auName', text('au > title > langstring'), (value) => value],
  ['auName', text('au > description > langstring'), (value) => value],
  [
    'dirPath',
    text('au > url'),
    (value) => `compiled_course/blocks/${asLink(value)}/index.html`,
  ],
];

const ATTRIBUTE_FIELDS: [
  Field,
  (manifest: Document) => string | null | undefined,
  (value: string) => string,
][] = [
  ['courseId', attribute('course', 'id'), (value) => value],
  ['courseId', attribute('block', 'id'), (value) => `${value}/week_1`],
  ['courseId', attribute('au', 'id'), (value) => `${value}/week_1/intro`],
  ['moveOn', attribute('au', 'moveOn'), (value) => value],
];

/** Values that a manifest could already hold, so their bytes must not change. */
const VALUES_WITH_THE_SAME_BYTES = [
  'a > b',
  "it's here",
  '日本語 العربية é',
  'rocket 🚀',
  '  two  spaces  ',
  'half ]] and ]>',
  'replacement \uFFFD',
];

const VALUES_WITH_AN_AMPERSAND = [
  'Lab & Quiz',
  '&lt;',
  '&amp;',
  '&#65;',
  '&unknown;',
  '&',
];

const VALUES_WITH_MARKUP = [
  'a < b',
  '<b>bold</b>',
  '</langstring></title><au id="x"><url>y</url></au>',
  '"/><au id="x" moveOn="Passed"/><course id="',
  '<!-- comment',
  '<![CDATA[ data ]]>',
  '<?target data?>',
  '&lt;<',
];

describe('the text of the course manifest', () => {
  const plainElements = listElements(
    parseManifest(generateCmi5Xml(makeCourse())),
  );

  describe.each([...TEXT_FIELDS, ...ATTRIBUTE_FIELDS])(
    'in %s',
    (field, read, expected) => {
      it.each(
        field === 'courseTitle' || field === 'moveOn' || field === 'dirPath'
          ? [
              ...VALUES_WITH_THE_SAME_BYTES,
              ...VALUES_WITH_AN_AMPERSAND,
              ...VALUES_WITH_MARKUP,
              'the end ]]> of data',
              'say "hello"',
            ]
          : ['<lake & "shore" ]]>'],
      )('gives back %j and adds no element', (value) => {
        const manifest = parseManifest(
          generateCmi5Xml(makeCourse({ [field]: value })),
        );

        expect(read(manifest)).toBe(expected(value));
        expect(listElements(manifest)).toEqual(plainElements);
      });
    },
  );

  it('has two units for two lessons', () => {
    expect(plainElements.filter((name) => name === 'au')).toHaveLength(2);
  });

  // The link of a lesson has to name a real folder, and a course id with such a
  // character is refused. Both have tests beside the files that they are for.
  describe.each(
    [...TEXT_FIELDS, ...ATTRIBUTE_FIELDS].filter(
      ([field]) => field !== 'dirPath' && field !== 'courseId',
    ),
  )('with an invisible character in %s', (field, read, expected) => {
    const cases = [
      ['a control character', 'be\u0000fo\u0008re\u001F', 'before'],
      ['a code that is no character', 'be\uFFFEfo\uFFFFre', 'before'],
      ['half of a pair', 'be\uD83D fore\uDE80', 'be\uFFFD fore\uFFFD'],
      ['characters around markup', ']]\u0001>', ']]>'],
    ];
    it.each(
      field === 'courseTitle' || field === 'moveOn' ? cases : cases.slice(0, 1),
    )('builds a manifest for %s', (_case, value, result) => {
      const manifest = parseManifest(
        generateCmi5Xml(makeCourse({ [field]: value })),
      );

      expect(read(manifest)).toBe(expected(result));
    });
  });
});

describe('the bytes of the course manifest', () => {
  const manifestOf = (field: Field, value: unknown) =>
    generateCmi5Xml(makeCourse({ [field]: value }));
  /** Puts a value in the manifest of the plain course without any change. */
  const withRawValue = (field: Field, value: string) =>
    manifestOf(field, 'marker').replaceAll('marker', () => value);

  describe.each(['courseTitle', 'courseId', 'dirPath'] as const)(
    'for %s',
    (field) => {
      it.each([...VALUES_WITH_THE_SAME_BYTES, 'tab\tand\nline\r\nbreak'])(
        'holds %j as it is',
        (value) => {
          expect(manifestOf(field, value)).toBe(withRawValue(field, value));
        },
      );

      it.each(VALUES_WITH_AN_AMPERSAND)(
        'changes only each & of %j',
        (value) => {
          const written = field === 'dirPath' ? asLink(value) : value;
          expect(manifestOf(field, value)).toBe(
            withRawValue(field, written.replaceAll('&', '&amp;')),
          );
        },
      );
    },
  );

  it.each(['courseDescription', 'blockDescription'] as const)(
    'holds a greater than sign in %s as it is',
    (field) => {
      expect(manifestOf(field, 'a > b')).toBe(withRawValue(field, 'a > b'));
    },
  );

  it.each(['courseTitle', 'courseDescription', 'blockDescription'] as const)(
    'holds a quote in %s as it is',
    (field) => {
      expect(manifestOf(field, 'say "hello"')).toBe(
        withRawValue(field, 'say "hello"'),
      );
    },
  );

  it.each(['courseId', 'moveOn'] as const)(
    'holds "]]>" in the attribute from %s as it is',
    (field) => {
      expect(manifestOf(field, 'a]]>b')).toBe(withRawValue(field, 'a]]>b'));
    },
  );

  it.each(VALUES_WITH_THE_SAME_BYTES)(
    'holds the names %j as they are',
    (value) => {
      const xml = generateCmi5Xml(
        makeCourse({ blockName: value, auName: value }),
      );

      expect(
        xml.split(`<langstring lang="en-US">${value}</langstring>`),
      ).toHaveLength(4);
    },
  );

  it('turns only the first underscore of the course title into a space', () => {
    expect(manifestOf('courseTitle', 'a_b_c')).toContain('>a b_c</langstring>');
  });

  it.each(['courseDescription', 'blockDescription'] as const)(
    'keeps the word that it always had for a missing %s',
    (field) => {
      expect(manifestOf(field, undefined)).toBe(
        withRawValue(field, 'undefined'),
      );
    },
  );
});
