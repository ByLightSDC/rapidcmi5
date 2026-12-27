export const sandBoxName = 'sandbox';
/** The folder that holds the sandbox until all of it is there. */
export const sandBoxSetupName = '.sandbox-setup';
export const courseNameInUseMessage =
  'This course name is already in use for this repository';
export const repoNameInUseMessage =
  'The directory name chosen is already in use.';
export const courseDeletionRunningMessage =
  'A course is being deleted. Try again when this has finished.';
export const saveRunningMessage =
  'The course is already being saved. Try again when the save has finished.';
export const pullRunningMessage =
  'The project is being pulled. Try again when the pull has finished.';
export const filesChangingMessage =
  'Files of the project are being changed. Try again when this has finished.';
export const unsavedTextMessage =
  'You have unsaved changes. Save or discard them in the Visual Designer, then try again.';
export const slideGoneMessage =
  'The slide you were on is no longer in the course.';
export const slideChangedMessage =
  'The slide has changed since it was read. Read it again before you update it.';
export const slideNotStoredMessage =
  'The text of the open slide could not be stored, so nothing was saved. The app shows the author why.';
export const courseRemovedMessage = (name: string, other?: string) =>
  `The files of the course "${name}" are no longer in the project, so the course was closed.` +
  (other === undefined ? '' : ` The course "${other}" is open now.`);
export const courseConflictsMessage = (name: string) =>
  `The course "${name}" has merge conflicts, so it is closed for now. Fix its files in Course Files and stage them in Version Control. Then choose the course again in the Visual Designer.`;
/** @param gitFolder The Git folder of the project, if the author can reach it. */
export const courseUncheckedMessage = (name: string, gitFolder?: string) =>
  `The app could not check the course "${name}" for merge conflicts, so it is closed for now. Choose the course again in the Visual Designer. If that does not help, ` +
  (gitFolder
    ? `delete the file ${gitFolder}/index of the project, run "git --git-dir=${gitFolder} reset" in its folder and choose the course again. If a merge was open, this ends it. Then first remove the conflict marks in Course Files, commit your files in Version Control and pull again.`
    : 'first copy the text that you want to keep out of Course Files. Then choose "Delete Project", and "Launch Sandbox" to start again.');
export const courseUnreadableMessage = (name: string) =>
  `The course "${name}" could not be read, so it is closed for now. Check its files in Course Files, then choose the course again in the Visual Designer.`;
export const outsideCourseMessage = (path: string) =>
  `This save was stopped because "${path}" is outside this course's folder. Copy your new text, then discard your changes.`;
export const viewedCourseIncompleteMessage = (from: string, to: string) =>
  `The course couldn't be renamed, and its files may be incomplete. Reload the editor and check the folders "${from}" and "${to}".`;
export const viewedCourseUnchangedMessage =
  "The course couldn't be renamed. Nothing in it was changed. Try renaming it again.";
const discardAgainMessage =
  'so nothing was changed in the editor. If you discard again, your changes are dropped and the course is closed.';
export const discardConflictsMessage = `The saved course has merge conflicts, ${discardAgainMessage}`;
export const discardUncheckedMessage = `The saved course could not be checked for merge conflicts, ${discardAgainMessage}`;
export const discardNotReadMessage = `The saved course could not be read from disk, ${discardAgainMessage}`;
