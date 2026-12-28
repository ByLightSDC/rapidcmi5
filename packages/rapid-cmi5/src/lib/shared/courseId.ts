import { randomUuid } from './randomUuid';

const containsUuid = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

/** Makes the id of a new course, which no other course has. */
export const newCourseId = (base: string) => `${base}/${randomUuid()}`;

/**
 * Makes such an id from a text that has no UUID yet. A published id can have its
 * UUID in any place, and it stays as it is.
 */
export const withUuid = (courseId: string) =>
  containsUuid.test(courseId) ? courseId : newCourseId(courseId);
