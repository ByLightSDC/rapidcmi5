export enum ViewModeEnum {
  Designer = 'Designer',
  CodeEditor = 'Code Editor',
  FormEditor = 'Form Editor',
  GitEditor = 'Git Editor',
  Changes = 'Changes',
  RepoSelector = 'Repo Selector',
}

/**
 * @enum MessageType
 */
export enum MessageType {
  cancelForm = 'cancelForm',
  saveCourse = 'saveCourse',
  saveForm = 'saveForm',
  navigate = 'navigate',
  changeCourse = 'changeCourse',
  changeLesson = 'changeLesson',
  createCourse = 'createCourse',
  downloadCourseZip = 'downloadCourseZip',
  testInPlayer = 'testInPlayer',
  remountLesson = 'remountLesson',
  changeCourseSettings = 'changeCourseSettings',
}

/** A place in the words of a slide, by up to 80 letters on each side without spaces. */
export type TextPlace = { before: string; after: string };
export type QuestionPlace = { card: number; question: number };
export type SlideCursor = TextPlace | QuestionPlace;

/** A slide in the outline of its course, as the author saw it. */
export type SlidePlace = {
  lessonPath: string;
  slidePath: string;
  /** The text of its file when the author chose it, unless a save came after. */
  shownText?: string;
  /** Where the cursor goes once the slide is open. */
  cursor?: TextPlace;
};

/**
 * @typedef {Object} Message
 * @property {string} type MessageType
 * @property {object} [meta] Additional information based on message type
 * @property {React.MouseEvent} [event] Mouse Event Associated with message
 */
export type Message = {
  type: string;
  meta?: {
    coursePath?: string;
    courseRequest?: string;
    /** The slide to show once the course is open. */
    slide?: SlidePlace;
    /** Names the fields of which the author agreed to lose the text. */
    leftFields?: string;
    message?: string;
    meta?: { destination?: ViewModeEnum };
  };
  event?: React.MouseEvent;
  topicId?: string;
};
