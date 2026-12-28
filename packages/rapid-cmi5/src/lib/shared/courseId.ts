import { randomUuid } from './randomUuid';

const endsInUuid = /\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Makes the id of a new course, which no other course has. */
export const newCourseId = (base: string) => `${base}/${randomUuid()}`;

/** Makes such an id from a text that can already end in the UUID of the course. */
export const withUuid = (courseId: string) =>
  endsInUuid.test(courseId) ? courseId : newCourseId(courseId);
