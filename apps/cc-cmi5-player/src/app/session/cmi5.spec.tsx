const mockCmi5 = jest.fn();
const mockFixtureActive = jest.fn();

jest.mock('@rapid-cmi5/ui', () => ({ debugLog: jest.fn() }));
jest.mock('@xapi/cmi5', () => ({
  __esModule: true,
  default: function () {
    return mockCmi5();
  },
}));
jest.mock('../dev/graderFixtureActivation', () => ({
  isGraderFixtureActive: () => mockFixtureActive(),
}));

afterEach(() => window.history.replaceState({}, '', '/'));

beforeEach(() => {
  jest.resetModules();
  mockCmi5.mockReset();
  mockFixtureActive.mockReset();
});

it.each([
  '/?fixture=team-graders',
  '/?fixture=team-graders&endpoint=https://lms.example/xapi&fetch=https://lms.example/auth&actor=real&activityId=real&registration=real&console=1',
])('starts an ordinary offline test session for %s', (url) => {
  mockFixtureActive.mockReturnValue(true);
  window.history.replaceState({}, '', url);
  mockCmi5.mockImplementation(() => {
    const params = new URLSearchParams(window.location.search);
    for (const key of [
      'endpoint',
      'fetch',
      'actor',
      'activityId',
      'registration',
    ]) {
      expect(params.get(key)).toBe('test');
    }
    expect(params.get('fixture')).toBe('team-graders');
    expect(params.has('console')).toBe(false);
  });
  jest.requireActual('./cmi5');
  expect(mockCmi5).toHaveBeenCalledTimes(1);
});

it('retains module-level LMS initialization for normal launches', () => {
  mockFixtureActive.mockReturnValue(false);
  const launch =
    '?endpoint=https://lms.example/xapi&fetch=https://lms.example/auth';
  window.history.replaceState({}, '', `/${launch}`);
  jest.requireActual('./cmi5');
  expect(mockCmi5).toHaveBeenCalledTimes(1);
  expect(window.location.search).toBe(launch);
});
