/**
 * @jest-environment jsdom
 */
import { usePublisher } from '@mdxeditor/gurx';
import { RC5ActivityTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import {
  defaultCodeRunnerContent,
  defaultCTFContent,
  defaultQuizContent,
  defaultScenarioContentStr,
  jsonFormatSpaces,
} from '@rapid-cmi5/ui';
import { renderHook } from '@testing-library/react';
import { useInsertActivity } from './InsertActivities';
import { useInsertFile } from './InsertFile';

jest.mock('@mdxeditor/gurx', () => ({
  Signal: jest.fn(),
  Cell: jest.fn(),
  Action: jest.fn(),
  usePublisher: jest.fn(),
}));

const insertActivity = jest.fn();

/** Inserts each activity in turn and returns the JSON text of each insert. */
const insertAll = (...activities: RC5ActivityTypeEnum[]): string[] => {
  const { result } = renderHook(() => useInsertActivity());
  activities.forEach((activity) => result.current(activity));
  return insertActivity.mock.calls.map(([node]) => node.children[0].value);
};

describe('useInsertActivity', () => {
  beforeEach(() => {
    insertActivity.mockClear();
    (usePublisher as jest.Mock).mockReturnValue(insertActivity);
  });

  it('leaves the width of new activities and downloads to the lesson', () => {
    insertAll(
      RC5ActivityTypeEnum.quiz,
      RC5ActivityTypeEnum.scenario,
      RC5ActivityTypeEnum.consoles,
      RC5ActivityTypeEnum.codeRunner,
      RC5ActivityTypeEnum.ctf,
    );
    const { result } = renderHook(useInsertFile);
    result.current();

    expect(insertActivity.mock.calls).toHaveLength(6);
    for (const [node] of insertActivity.mock.calls) {
      expect(node.attributes ?? {}).not.toHaveProperty('contentWidth');
    }
  });

  it.each([
    [RC5ActivityTypeEnum.quiz, 'quiz-', defaultQuizContent],
    [RC5ActivityTypeEnum.ctf, 'ctf-', defaultCTFContent],
    [RC5ActivityTypeEnum.codeRunner, 'code-runner-', defaultCodeRunnerContent],
  ])('gives every new %s its own id', (activity, prefix, defaults) => {
    const inserted = insertAll(activity, activity);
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
    expect(insertAll(RC5ActivityTypeEnum.scenario)).toEqual([
      defaultScenarioContentStr,
    ]);
  });
});
