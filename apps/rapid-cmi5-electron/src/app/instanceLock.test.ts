import { isWaitingForUpdate, takeInstanceLock } from './instanceLock';

const { APPIMAGE_SILENT_INSTALL } = process.env;
beforeEach(() => delete process.env.APPIMAGE_SILENT_INSTALL);
afterAll(() => {
  if (APPIMAGE_SILENT_INSTALL !== undefined)
    process.env.APPIMAGE_SILENT_INSTALL = APPIMAGE_SILENT_INSTALL;
});

/** An app whose lock another one holds for a number of requests. */
const appWithLockHeld = (requests: number) => {
  let asked = 0;
  return {
    requestSingleInstanceLock: jest.fn<
      boolean,
      [data?: Record<string, unknown>]
    >(() => {
      asked += 1;
      return asked > requests;
    }),
  };
};

test('a second start gives up at once', () => {
  const app = appWithLockHeld(1);

  expect(takeInstanceLock(app)).toBe(false);
  expect(app.requestSingleInstanceLock).toHaveBeenCalledTimes(1);
  expect(
    isWaitingForUpdate(app.requestSingleInstanceLock.mock.calls[0][0]),
  ).toBe(false);
});

test('an updated app waits for the old one, and says so', () => {
  process.env.APPIMAGE_SILENT_INSTALL = 'true';
  const app = appWithLockHeld(2);

  expect(takeInstanceLock(app)).toBe(true);
  for (const [data] of app.requestSingleInstanceLock.mock.calls)
    expect(isWaitingForUpdate(data)).toBe(true);
});

test('an updated app gives up when the old one stays open', () => {
  process.env.APPIMAGE_SILENT_INSTALL = 'true';

  expect(takeInstanceLock(appWithLockHeld(Infinity), 300)).toBe(false);
});
