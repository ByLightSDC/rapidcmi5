import {
  classifyAccessError,
  getErrorStatus,
  isNotFoundError,
  isScenarioAccessIssue,
} from './accessErrors';

describe('getErrorStatus', () => {
  it('reads an axios error status', () => {
    expect(getErrorStatus({ response: { status: 403 } })).toBe(403);
  });

  it('reads a tDisplayError status and ignores its -1 default', () => {
    expect(getErrorStatus({ status: 404, message: 'x' })).toBe(404);
    expect(getErrorStatus({ status: -1, message: 'x' })).toBeUndefined();
  });

  it('prefers GraphQL extensions over the 200 HTTP status', () => {
    const error = {
      response: {
        status: 200,
        errors: [
          {
            message: 'Access denied',
            extensions: { code: 'FORBIDDEN', status: 403 },
          },
        ],
      },
    };
    expect(getErrorStatus(error)).toBe(403);
  });

  it('maps a GraphQL code when extensions has no status', () => {
    expect(
      getErrorStatus({ errors: [{ extensions: { code: 'NOT_FOUND' } }] }),
    ).toBe(404);
    expect(
      getErrorStatus({ errors: [{ extensions: { code: 'UNAUTHORIZED' } }] }),
    ).toBe(401);
  });

  it('returns undefined for strings, nulls and plain errors', () => {
    expect(getErrorStatus('boom')).toBeUndefined();
    expect(getErrorStatus(null)).toBeUndefined();
    expect(getErrorStatus(new Error('boom'))).toBeUndefined();
  });
});

describe('classifyAccessError', () => {
  it('classifies 403 and 401', () => {
    expect(classifyAccessError({ response: { status: 403 } })).toBe(
      'forbidden',
    );
    expect(classifyAccessError({ response: { status: 401 } })).toBe(
      'unauthenticated',
    );
  });

  it('does not treat 404 or 500 as a denial', () => {
    expect(classifyAccessError({ response: { status: 404 } })).toBeUndefined();
    expect(classifyAccessError({ response: { status: 500 } })).toBeUndefined();
  });
});

describe('isNotFoundError', () => {
  it('detects REST and GraphQL 404s', () => {
    expect(isNotFoundError({ status: 404 })).toBe(true);
    expect(
      isNotFoundError({ errors: [{ extensions: { code: 'NOT_FOUND' } }] }),
    ).toBe(true);
    expect(isNotFoundError({ status: 403 })).toBe(false);
  });
});

describe('isScenarioAccessIssue', () => {
  it('accepts known kinds only', () => {
    expect(isScenarioAccessIssue({ kind: 'forbidden' })).toBe(true);
    expect(
      isScenarioAccessIssue({ kind: 'notAvailable', scenarioName: 'x' }),
    ).toBe(true);
    expect(isScenarioAccessIssue({ kind: 'other' })).toBe(false);
    expect(isScenarioAccessIssue('forbidden')).toBe(false);
  });
});
