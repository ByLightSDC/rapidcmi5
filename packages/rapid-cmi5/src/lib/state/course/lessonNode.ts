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

/** Older slides can have an empty title. Keep the display name out of the saved course. */
export function slideLabel(name: string, index: number) {
  return name.trim() ? name : `Slide ${index + 1}`;
}

export function outlineLabel(node: ILessonNode) {
  return node.type === LessonTreeNodeType.Slide
    ? slideLabel(node.name, node.slide ?? 0)
    : node.name;
}
