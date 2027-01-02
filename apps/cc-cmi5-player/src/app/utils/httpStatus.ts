export function httpStatus(error: unknown): number | undefined {
  const failure = error as {
    response?: { status?: unknown };
    status?: unknown;
  };
  const status = failure?.response?.status ?? failure?.status;
  return typeof status === 'number' && status > 0 ? status : undefined;
}

export const retryable = (status?: number) =>
  !status ||
  status === 408 ||
  status === 429 ||
  (status >= 500 && status < 600);
