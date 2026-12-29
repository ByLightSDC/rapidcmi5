import { isRefusedCall, refusalMessage } from './gitIndex';

// The preload script of the desktop app contains this file through pullRules.ts,
// so it imports no package.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function hasErrorCode(error: unknown, code: string) {
  return isRecord(error) && error.code === code;
}

export function hasErrorName(error: unknown, name: string) {
  return isRecord(error) && error.name === name;
}

export function gitErrorData(error: unknown): Record<string, unknown> {
  return isRecord(error) && isRecord(error.data) ? error.data : {};
}

export function errorMessage(error: unknown, fallback = 'Unknown error') {
  if (typeof error === 'string' && error) return error;
  if (isRefusedCall(error)) return refusalMessage(error);
  return isRecord(error) && typeof error.message === 'string' && error.message
    ? error.message
    : fallback;
}
