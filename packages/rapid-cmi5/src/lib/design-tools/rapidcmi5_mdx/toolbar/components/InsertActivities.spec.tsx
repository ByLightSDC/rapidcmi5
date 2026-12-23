/**
 * @jest-environment jsdom
 */
import { usePublisher } from '@mdxeditor/gurx';
import { ThemeProvider } from '@mui/material';
import {
  defaultCodeRunnerContent,
  defaultCTFContent,
  defaultQuizContent,
  defaultScenarioContentStr,
  jsonFormatSpaces,
  lightTheme,
} from '@rapid-cmi5/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { InsertActivities } from './InsertActivities';

jest.mock('@mdxeditor/gurx', () => ({
  Signal: jest.fn(),
  Cell: jest.fn(),
  Action: jest.fn(),
  usePublisher: jest.fn(),
}));
jest.mock('react-redux', () => ({
  ...jest.requireActual('react-redux'),
  useSelector: () => undefined,
}));
jest.mock('../../../../state/store/courseBuilderReducer', () => ({}));

const insertActivity = jest.fn();

/** Clicks each label in turn and returns the JSON text of each insert. */
const insertAll = (...labels: string[]): string[] => {
  render(
    <ThemeProvider theme={lightTheme}>
      <InsertActivities />
    </ThemeProvider>,
  );
  labels.forEach((label) => fireEvent.click(screen.getByText(label)));
  return insertActivity.mock.calls.map(([node]) => node.children[0].value);
};

describe('InsertActivities', () => {
  beforeEach(() => {
    insertActivity.mockClear();
    (usePublisher as jest.Mock).mockReturnValue(insertActivity);
  });

  it.each([
    ['Quiz', 'quiz-', defaultQuizContent],
    ['Capture The Flag', 'ctf-', defaultCTFContent],
    ['Code Runner', 'code-runner-', defaultCodeRunnerContent],
  ])('gives every new %s its own id', (label, prefix, defaults) => {
    const inserted = insertAll(label, label);
    const ids = inserted.map((json) => JSON.parse(json).cmi5QuizId);

    expect(ids[0]).not.toBe(ids[1]);
    inserted.forEach((json, index) => {
      expect(ids[index].startsWith(prefix)).toBe(true);
      expect(json).toBe(
        JSON.stringify(
          { ...defaults, cmi5QuizId: ids[index] },
          null,
          jsonFormatSpaces,
        ),
      );
    });
  });

  it('inserts other activities unchanged', () => {
    expect(insertAll('Scenario')).toEqual([defaultScenarioContentStr]);
  });
});
