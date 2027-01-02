import { test as base, expect } from '@playwright/test';
import { Consoles } from './consoles';
import { Labs } from './labs';
import { serveLesson, type Lesson } from './lesson';
import { Lms } from './lms';
import { SignOn } from './signOn';

interface Fixtures {
  playerOrigin: string;
  /** Requests that no made-up server knows. Each one is stopped and fails the test. */
  unexpected: string[];
  lms: Lms;
  labs: Labs;
  consoles: Consoles;
  /** Opens a lesson as an LMS would. By default it has one lab for one learner. */
  openLesson: (lesson?: Partial<Lesson>) => Promise<void>;
}

export const test = base.extend<Fixtures>({
  playerOrigin: async ({ baseURL }, use) => {
    if (!baseURL) throw new Error('The player needs a base URL.');
    await use(new URL(baseURL).origin);
  },
  unexpected: [
    async ({ context, playerOrigin }, use, testInfo) => {
      const socketOrigin = playerOrigin.replace('http', 'ws');
      const unexpected: string[] = [];
      // A route that is added later comes first, so these see only what is left over.
      await context.route(
        (url) => url.origin !== playerOrigin,
        (route) => {
          const request = route.request();
          unexpected.push(`${request.method()} ${request.url()}`);
          return route.abort();
        },
      );
      await context.routeWebSocket(
        (url) => url.origin !== socketOrigin,
        (socket) => {
          unexpected.push(`Socket ${socket.url()}`);
          return socket.close();
        },
      );
      await use(unexpected);
      if (unexpected.length) {
        // A case that is marked as an expected failure must fail here as well.
        testInfo.expectedStatus = 'passed';
        throw new Error(`Unexpected requests:\n${unexpected.join('\n')}`);
      }
    },
    { auto: true },
  ],
  lms: async ({ context, unexpected }, use) => {
    const lms = new Lms(unexpected);
    await lms.serve(context);
    await use(lms);
  },
  labs: [
    async ({ context, unexpected }, use) => {
      const labs = new Labs(unexpected);
      await labs.serve(context);
      await use(labs);
    },
    { auto: true },
  ],
  consoles: [
    async ({ context }, use) => {
      const consoles = new Consoles();
      await consoles.serve(context);
      await use(consoles);
    },
    { auto: true },
  ],
  openLesson: async ({ page, context, playerOrigin, unexpected, lms }, use) => {
    await new SignOn(unexpected, playerOrigin).serve(context);
    await use(async (lesson = {}) => {
      if (lesson.moveOn) lms.moveOn = lesson.moveOn;
      await serveLesson(context, lesson);
      await page.goto(`index.html?${lms.launch}`);
    });
  },
});

export { expect };
