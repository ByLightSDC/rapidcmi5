import type { INode } from 'react-accessible-treeview/dist/TreeView/types';

export enum LessonTreeNodeType {
  Root,
  Course,
  Block,
  Lesson,
  Slide,
}

export interface ILessonNode extends INode {
  type?: LessonTreeNodeType;
  block?: number;
  name: string;
  lesson?: number;
  slide?: number;
  /** The lesson has no other slide, so this one cannot be deleted. */
  isOnlySlide?: boolean;
  activity?: 'quiz' | 'ctf' | 'codeRunner' | 'scenario' | 'consoles';
}
