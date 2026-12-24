export const sandBoxName = 'sandbox';
export const courseNameInUseMessage =
  'This course name is already in use for this repository';
export const repoNameInUseMessage =
  'The directory name chosen is already in use.';
export const courseDeletionRunningMessage =
  'A course is being deleted. Try again when this has finished.';
export const saveRunningMessage =
  'The course is already being saved. Try again when the save has finished.';
export const outsideCourseMessage = (path: string, canRename: boolean) =>
  `This save was stopped because "${path}" is outside this course's folder. Copy your new text, then discard your changes.${
    canRename ? ' Renaming this course from the course menu can repair it.' : ''
  }`;
