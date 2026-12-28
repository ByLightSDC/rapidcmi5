export const sandBoxName = 'sandbox';
/** The folder that holds the sandbox until all of it is there. */
export const sandBoxSetupName = '.sandbox-setup';
export const courseNameInUseMessage =
  'This course name is already in use for this repository';
export const courseTitleMissingMessage = 'The course needs a title.';
export const nameInProjectMessage = (name: string) =>
  `"${name}" already exists in this project. Choose another name.`;
export const projectNotListedMessage =
  'The project could not be read, so the course was not created. Try again.';
export const repoNameInUseMessage =
  'The directory name chosen is already in use.';
export const courseDeletionRunningMessage =
  'A course is being deleted. Try again when this has finished.';
export const saveRunningMessage =
  'The course is already being saved. Try again when the save has finished.';
export const pullRunningMessage =
  'The project is being pulled. Try again when the pull has finished.';
export const outsideCourseMessage = (path: string) =>
  `This save was stopped because "${path}" is outside this course's folder. Copy your new text, then discard your changes.`;
export const viewedCourseIncompleteMessage = (from: string, to: string) =>
  `The course couldn't be renamed, and its files may be incomplete. Reload the editor and check the folders "${from}" and "${to}".`;
export const viewedCourseUnchangedMessage =
  "The course couldn't be renamed. Nothing in it was changed. Try renaming it again.";
