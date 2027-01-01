export const rendererAppPort = 4200;
export const rendererAppName = 'rapid-cmi5-electron-frontend';

/** The channel on which a page asks for the number that its calls carry. */
export const ownerChannel = 'renderer:own';

/** The tasks that the page does for an assistant. The terminal and the assistants have streams of their own. */
export const pageTasks = [
  'slide:readCurrent',
  'slide:suggest',
  'slide:read',
  'course:outline',
  'lesson:draft',
] as const;
export type PageTask = (typeof pageTasks)[number];

/** How the page answers a task of an assistant. */
export type PageAnswer = `${PageTask}:done`;
