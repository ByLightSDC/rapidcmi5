import { httpStatus } from './httpStatus';

/**
 * Status 404 means that the document does not exist, unless the answer is about
 * the session. The Moodle plugin sends the same status for a session that it
 * cannot find, and that says nothing about the document.
 */
export function isMissingDocument(error: unknown): boolean {
  if (httpStatus(error) !== 404) return false;
  const body = (error as { response?: { data?: unknown } }).response?.data;
  const text = typeof body === 'string' ? body : (JSON.stringify(body) ?? '');
  return !/session not found/i.test(text);
}
