import { render, screen } from '@testing-library/react';
import {
  isScenarioAccessIssue,
  type ScenarioAccessIssue,
} from '../../utils/accessErrors';
import ScenarioAccessAlert from './ScenarioAccessAlert';

const cases: [ScenarioAccessIssue['kind'], RegExp][] = [
  ['noTeamSignOn', /needs team sign-on, and this lesson is not set up for it/],
  [
    'teamWithIndividual',
    /is set up for an individual lab, and individual labs and team exercises cannot run in the same lesson yet/,
  ],
];

describe('the reason a lesson cannot open a team exercise', () => {
  it.each(cases)('is told to the learner for %s', (kind, reason) => {
    const issue = { kind, scenarioName: 'Team lab' };
    render(<ScenarioAccessAlert issue={issue} />);

    const text = screen.getByRole('alert').textContent;
    expect(text).toContain('Team exercise "Team lab"');
    expect(text).toMatch(reason);
    expect(text).toContain('You can still use the rest of the lesson');
    expect(text).toContain('Contact your instructor');
    expect(text).not.toMatch(/reload|session|failed/i);
    expect(isScenarioAccessIssue(issue)).toBe(true);
  });
});
