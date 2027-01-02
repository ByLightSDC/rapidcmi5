import type { BrowserContext } from '@playwright/test';
import { defaultSignOnUrl } from './signOn';

export interface Lesson {
  kind: 'individual' | 'team';
  signOnUrl?: string;
  /** The names of the lab blocks on the first slide. The other two hold only text. */
  labs: string[];
  /** Stands above the lab blocks. */
  text: string;
  /** False leaves the block on the slide without the setup that the lesson needs for it. */
  isSetUp: boolean;
  asksForClass: boolean;
  defaultClassId?: string;
  /** Colours of an organisation, over those of the player. */
  theme?: object;
  courseTheme?: object;
  singleSlide?: boolean;
  moveOn?: 'CompletedAndPassed' | 'CompletedOrPassed';
}

const usualLesson: Lesson = {
  kind: 'individual',
  labs: ['Practice lab'],
  text: '',
  isSetUp: true,
  asksForClass: false,
};

function labBlock(
  name: string,
  { kind, asksForClass, defaultClassId }: Lesson,
) {
  const block = { name, uuid: name, promptClass: asksForClass, defaultClassId };
  const directive = kind === 'team' ? 'consoles' : 'scenario';
  return `:::${directive}\n\`\`\`json\n${JSON.stringify(block)}\n\`\`\`\n:::`;
}

function lessonSetup({ kind, labs, isSetUp, asksForClass }: Lesson) {
  if (!isSetUp) return {};
  if (kind === 'team') return { teamSSOEnabled: true };
  return {
    rangeosScenarioName: labs[0],
    rangeosScenarioUUID: labs[0],
    promptClassId: asksForClass,
  };
}

/** Puts the files of a lesson, and the addresses of the made-up servers, beside the player. */
export async function serveLesson(
  context: BrowserContext,
  changes: Partial<Lesson>,
) {
  const lesson = { ...usualLesson, ...changes };
  const blocks = lesson.labs.map((name) => labBlock(name, lesson));
  const slides = [
    ['# Labs', lesson.text, ...blocks].join('\n\n'),
    ...(lesson.singleSlide ? [] : ['# Second slide', '# Third slide']),
  ].map((content, index) => ({
    slideTitle: `Slide ${index + 1}`,
    type: 'markdown',
    filepath: `course/lesson/${index + 1}.md`,
    content,
  }));
  const au = { auName: 'lesson', dirPath: 'course/lesson' };

  await context.route('**/au/config.json', (route) =>
    route.fulfill({
      json: {
        ...au,
        title: 'Lesson',
        slideDwellSeconds: 1,
        moveOn: lesson.moveOn ?? 'CompletedOrPassed',
        slides,
        ...lessonSetup(lesson),
      },
    }),
  );
  await context.route('**/RC5.yaml', (route) =>
    // JSON is valid YAML.
    route.fulfill({
      json: {
        courseTitle: 'Course',
        courseTheme: lesson.courseTheme,
        courseId: 'https://example.com/course',
        courseDescription: '',
        blocks: [
          {
            blockName: 'course',
            blockDescription: '',
            aus: [{ ...au, slides: [] }],
          },
        ],
      },
    }),
  );
  await context.route('**/cfg.json', (route) =>
    route.fulfill({
      json: {
        locations: [
          {
            name: 'default',
            url: '*',
            config: {
              DEVOPS_API_URL: 'https://labs.example.com',
              DEVOPS_GQL_URL: 'https://labs.example.com/graph',
              DEVOPS_GQL_SUBSCRIPTIONS_URL: 'wss://labs.example.com/live',
              KEYCLOAK_URL: lesson.signOnUrl ?? defaultSignOnUrl,
              KEYCLOAK_REALM: 'course',
              KEYCLOAK_CLIENT_ID: 'player',
              KEYCLOAK_SCOPE: 'profile',
              THEME: lesson.theme,
            },
          },
        ],
      },
    }),
  );
}
