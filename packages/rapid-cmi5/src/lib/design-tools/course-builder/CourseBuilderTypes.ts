export enum ViewModeEnum {
  Designer = 'Designer',
  CodeEditor = 'Code Editor',
  FormEditor = 'Form Editor',
  GitEditor = 'Git Editor',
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
    message?: string;
    meta?: { destination?: ViewModeEnum };
  };
  event?: React.MouseEvent;
  topicId?: string;
};

/**
 * @interface IDesignerContext
 * @property {boolean} isEnabled
 * @property {(message: Message) => void} sendMessage
 */
export interface IDesignerContext {
  isEnabled: boolean;
  sendMessage: (message: Message) => void;
}
