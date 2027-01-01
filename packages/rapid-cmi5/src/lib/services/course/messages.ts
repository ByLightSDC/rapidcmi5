import { keepTextAdvice } from '../git/gitIndex';

export const sandBoxName = 'sandbox';
/**
 * The folder in which older versions built the sandbox. One that was stopped
 * can have left it behind, unfinished.
 */
export const sandBoxSetupName = '.sandbox-setup';
export const courseNameInUseMessage =
  'This course name is already in use for this repository';
export const courseFolderInUseMessage = (folder: string) =>
  `${courseNameInUseMessage}. The project has "${folder}" already, and it was not changed. Give the course another name.`;
export const courseNameMissingMessage =
  'Give the course a name with letters or numbers.';
/** Why nothing of a course package was written, with the entry that is the reason. */
export const importRefusedMessage = (entry: string, reason: string) =>
  `The course was not imported, because "${entry}" in the ZIP file ${reason}.`;
export const courseTitleMissingMessage = 'The course needs a title.';
export const nameInProjectMessage = (name: string) =>
  `"${name}" already exists in this project. Choose another name.`;
/** Why Project Files does not rename or delete a file or folder of a course. */
export const namedByCourseMessage = (name: string) =>
  `"${name}" belongs to a course, so rename or delete it in the Course outline.`;
export const slideFileMissingMessage = (path: string) =>
  `The file "${path}" of this slide is missing. Put the file back and open the course again, or delete the slide in the Course outline.`;
export const projectNotListedMessage =
  'The project could not be read, so the course was not created. Try again.';
export const repoNameInUseMessage =
  'The directory name chosen is already in use. If that folder holds a course without Git, create a project with another name, copy the course into it and open that project again.';
export const sandboxBlockedMessage = (folder: string) =>
  `The folder "${folder}" is in the way of the sandbox.`;
export const courseDeletionRunningMessage =
  'A course is being deleted. Try again when this has finished.';
export const saveRunningMessage =
  'The course is already being saved. Try again when the save has finished.';
export const pullRunningMessage =
  'The project is being pulled. Try again when the pull has finished.';
export const filesChangingMessage =
  'Files of the project are being changed. Try again when this has finished.';
export const unsavedTextMessage =
  'You have unsaved changes. Save them, or choose Discard unsaved changes in the course menu, then try again.';
export const unsavedFieldBlocksMessage =
  'A field on the slide has a change that is not saved. Correct the field and save, or discard your changes, then try again.';
export const courseLoadingStatus = 'The course is loading.';
export const courseLoadingMessage = `${courseLoadingStatus} Try again when this has finished.`;
export const unsavedInReviewMessage =
  'You have unsaved changes, and nothing can be saved while a pull waits for your decisions. End the pull, save and commit your changes, then pull again.';
export const unsavedHalfwayMessage =
  'You have unsaved changes, and nothing can be saved while a pull waits for your decisions. Copy your new text, discard the changes in the course menu or in Project Files, then try again.';
export const endPullToSaveMessage =
  'A pull is waiting for your decisions, so nothing was saved. Your text is still in the editor. End the pull to save now. This changes no file, but it drops your decisions, and you can pull again later.';
export const unsavedFileMessage =
  'The open file has unsaved changes. Save or discard them in Project Files, then try again.';
export const slideGoneMessage =
  'The slide you were on is no longer in the course.';
export const editorCrashedMessage =
  'The slide editor has crashed. Open the file of the slide in Project Files and correct its text if that is the cause. Then open Course outline to start the editor again.';
export const slideChangedMessage =
  'The slide has changed since it was read. Read it again before you suggest an edit.';
export const courseRemovedMessage = (name: string, other?: string) =>
  `The files of the course "${name}" are no longer in the project, so the course was closed.` +
  (other === undefined ? '' : ` The course "${other}" is open now.`);
export const courseConflictsMessage = (name: string) =>
  `The course "${name}" has merge conflicts, so it is closed for now. Fix its files in Project Files and stage them in Source Control. Then open the course again from the course menu at the top.`;
export const courseUncheckedMessage = (name: string, reason: string) =>
  `The app could not check the course "${name}" for merge conflicts, so it is closed for now. The check changed no file. Its reason: ${reason}. Look at the files of the course in Project Files and at the changes in Changes. Then open the course again from the course menu at the top.`;
export const courseUnreadableMessage = (name: string) =>
  `The course "${name}" could not be read, so it is closed for now. Check its files in Project Files, then open the course menu at the top and choose Retry.`;
export const slideUnreadableMessage = (name: string, file: string) =>
  `The slide file "${file}" could not be read, so the course "${name}" is closed for now. Check the file in Project Files, then open the course again from the course menu at the top.`;
export const courseKeptOpenMessage = (name: string) =>
  `The course "${name}" was not opened, because the course that is open has changes. Save or discard them, then choose "${name}" again.`;
const copyThenDiscard =
  'so your changes cannot be saved now. Copy your new text, then discard your changes.';
/** Why the course that is still in the editor cannot be saved, by what was found. */
export const unsafeToSaveMessages = {
  conflicts: (name: string) =>
    `The course "${name}" has merge conflicts, ${copyThenDiscard} After that, fix the files of the course in Project Files and stage them in Source Control.`,
  unchecked: (name: string, reason: string) =>
    `The app could not check the course "${name}" for merge conflicts, ${copyThenDiscard} The check changed no file. Its reason: ${reason}. After the discard, look at the files of the course in Project Files and at the changes in Source Control.`,
  unreadable: (name: string) =>
    `The course "${name}" could not be read, ${copyThenDiscard} After that, check the files of the course in Project Files.`,
};
/** Tells which pasted courses have the same id as the course they are a copy of. */
export const courseIdKeptMessage = (files: string[]) => {
  const names = files.map((file) => `"${file}"`).join(' and ');
  const start = `The app could not safely change the course id in ${names}.`;
  return files.length === 1
    ? `${start} This course keeps the id of the original, so an LMS takes both for the same course. Check the file and give it another courseId.`
    : `${start} These courses keep the ids of the originals, so an LMS takes each for the same course as its original. Check the files and give each course another courseId.`;
};
/** Tells which pasted courses can only be saved after a rename. */
export const slidePathsKeptMessage = (files: string[]) => {
  const names = files.map((file) => `"${file}"`).join(' and ');
  return files.length === 1
    ? `The slides in ${names} still name the folder of the original, so rename the course before you edit it.`
    : `The slides in ${names} still name the folders of the originals, so rename these courses before you edit them.`;
};
export const ignoredUploadMessage = (name: string) =>
  `${name} was added to the lesson, but this project's .gitignore leaves it out of Git, so collaborators will not get it.`;
export const earlierVersionMessage =
  'Git still has an earlier version of a file here. Look at this change in Changes before you commit.';
/** Names slides of an earlier save that another program changed before they were staged. */
export const slidesLeftOutMessage = (files: string[]) =>
  files.length === 1
    ? `${files[0]} was changed outside the editor or could not be read, so it was not staged. ${keepTextAdvice}`
    : `${files.join(' and ')} were changed outside the editor or could not be read, so they were not staged. ${keepTextAdvice}`;
export const outsideCourseMessage = (path: string) =>
  `This save was stopped because "${path}" is outside this course's folder. Copy your new text, then discard your changes.`;
export const lessonOutsideCourseMessage = (path: string) =>
  `The folder of this lesson, "${path}", is outside this course's folder, so no file can be added to it. Nothing was changed.`;
export const viewedCourseIncompleteMessage = (from: string, to: string) =>
  `The course couldn't be renamed, and its files may be incomplete. Reload the editor and check the folders "${from}" and "${to}".`;
export const viewedCourseUnchangedMessage =
  "The course couldn't be renamed. Nothing in it was changed. Try renaming it again.";
const discardAgainMessage =
  'so nothing was changed in the editor. If you discard again, your changes are dropped and the course is closed.';
export const discardConflictsMessage = `The saved course has merge conflicts, ${discardAgainMessage}`;
export const discardUncheckedMessage = `The saved course could not be checked for merge conflicts, ${discardAgainMessage}`;
export const discardNotReadMessage = `The saved course could not be read from disk, ${discardAgainMessage}`;
