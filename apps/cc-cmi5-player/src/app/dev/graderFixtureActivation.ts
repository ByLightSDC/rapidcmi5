import { environment } from '../../environments/environment';

export function isGraderFixtureActive() {
  return (
    !environment.production &&
    new URLSearchParams(window.location.search).get('fixture') ===
      'team-graders'
  );
}
