export const pullFailMessage = 'Pull failed! Please try again.';
export const lastCourseMessage =
  'You MUST have at least one course in your repo.';
export const deleteCourseFailMessage = 'Could not delete this course';
export const addSlideFailMessage =
  'The slide could not be added, because the lesson folder could not be read.';
export const addSlideLessonGoneMessage =
  'The slide was not added, because its lesson was moved or closed in the meantime.';
export const createLessonCourseGoneMessage =
  'The lesson was not created, because its course was closed in the meantime.';
export const createLessonBlockChangedMessage =
  'The lesson was not created, because its block was changed in the meantime.';
export const deleteLessonBlockChangedMessage =
  'The lesson was not deleted, because its block was changed in the meantime.';
export const otherCourseOpenMessage =
  'The editor does not hold the course that is selected in this project. Open the course again before you save.';
export const noCourseToSaveMessage =
  'No course is open, so nothing was saved. Create or open a course first.';
export const unfinishedSaveMessage =
  'The last save stopped part way, so the files on disk do not match the course yet. Save the course first.';
export const slideNotFoundMessage =
  'This slide is no longer in the course, so nothing was opened. Close this message to see the changes as they are now.';
export const slideFileChangedMessage =
  'The file of this slide changed after it was listed, so nothing was opened. Close this message to see the changes as they are now.';

export const editsBeforeSlideMessage =
  'The slide was not opened, because the open course changed while it was being read. Save or discard unsaved edits, then try again.';

export const editsBeforeDiscardMessage =
  'Nothing was discarded, because the open course changed while the saved one was being read. Choose Discard again to drop these changes too.';

export const courseNotReadMessage =
  'The course could not be read from disk, so nothing was changed in the editor.';
export const gitStatusNotReadTitle = 'Git Status Not Available';
export const gitStatusNotReadMessage =
  'The project is open, but its Git status could not be read. The list of changes can be incomplete, and saved files may not be staged or committed.';
export const statusNotReadAgainMessage =
  'The Git status could not be read again, so the list may be out of date.';
export const statusNotReadAfterSaveMessage =
  "Couldn't check the Git status. Read Status Again in Source Control.";
export const statusNotReadAfterCommitMessage =
  'The commit was made, but the Git status could not be read again. Read the status again before changing what is staged.';
export const courseCreatedNotStagedMessage =
  'The course was created, but its files could not be staged. Stage them in Source Control.';
export const courseRenamedNotStagedMessage =
  'The course was renamed, but its files could not be staged. Stage them in Source Control.';
