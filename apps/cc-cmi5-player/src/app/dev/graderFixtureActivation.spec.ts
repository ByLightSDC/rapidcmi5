import { environment } from '../../environments/environment';
import { isGraderFixtureActive } from './graderFixtureActivation';

afterEach(() => {
  environment.production = false;
  window.history.replaceState({}, '', '/');
});

it('requires an explicit fixture opt-in in development', () => {
  expect(isGraderFixtureActive()).toBe(false);
  window.history.replaceState({}, '', '/?fixture=other');
  expect(isGraderFixtureActive()).toBe(false);
  window.history.replaceState({}, '', '/?fixture=team-graders');
  expect(isGraderFixtureActive()).toBe(true);
});

it('ignores the fixture opt-in in production', () => {
  environment.production = true;
  window.history.replaceState({}, '', '/?fixture=team-graders');
  expect(isGraderFixtureActive()).toBe(false);
});
