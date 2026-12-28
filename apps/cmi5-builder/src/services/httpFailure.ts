import { isAxiosError } from 'axios';

export function httpFailure(message: string, error: unknown) {
  const status = isAxiosError(error) && error.response?.status;
  return new Error(status ? `${message} (HTTP ${status})` : message);
}
