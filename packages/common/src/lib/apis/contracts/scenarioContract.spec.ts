import { TsRestResponseValidationError, validateResponse } from '@ts-rest/core';
import { describe, expect, it } from 'vitest';
import { scenarioContract } from './scenarioContract';

describe('scenario response validation', () => {
  const validateScenario = (body: unknown) =>
    validateResponse({
      appRoute: scenarioContract.getScenario,
      response: { status: 200, body },
    }).body;

  it('preserves optional metadata with arbitrary JSON values', () => {
    const scenario = { uuid: 'scenario-1' };
    const metadata = { enabled: true, count: 3, details: { tags: ['lab'] } };

    expect(validateScenario(scenario)).toEqual(scenario);
    expect(validateScenario({ ...scenario, metadata })).toEqual({
      ...scenario,
      metadata,
    });
  });

  it('rejects metadata that is not a record', () => {
    expect(() =>
      validateScenario({ uuid: 'scenario-1', metadata: ['lab'] }),
    ).toThrow(TsRestResponseValidationError);
  });
});
