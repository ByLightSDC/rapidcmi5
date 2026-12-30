import {
  ChevronRight,
  Ellipsis,
  Plus,
  CodeXml,
  Flag,
  ListChecks,
  FlaskConical,
} from 'lucide-react';
import type { Identifier } from 'dnd-core';
import { useDrag, useDrop } from 'react-dnd';

import React, { useLayoutEffect, useRef } from 'react';
import { ToolButton, controlSizes } from '@rapid-cmi5/ui';
import { ITreeViewOnNodeSelectProps } from 'react-accessible-treeview';
import {
  ILessonNode,
  LessonTreeNodeType,
} from '../../../../state/course/lessonNode';

const activityMarks = {
  quiz: { Icon: ListChecks, name: 'Quiz' },
  ctf: { Icon: Flag, name: 'Capture the flag' },
  codeRunner: { Icon: CodeXml, name: 'Code Runner' },
  scenario: { Icon: FlaskConical, name: 'Lab' },
  consoles: { Icon: FlaskConical, name: 'Team lab' },
};

interface NodeProps {
  isOpen: boolean;
  isReadOnly?: boolean;
  element: ILessonNode;
  siblingCount: number;

  currentBlock?: number;
  currentLesson?: number;
  onMenu: (anchor: HTMLElement, node: ILessonNode, count: number) => void;
  onAppend: (node: ILessonNode) => void;
  moveNode: (dragIndex: ILessonNode, hoverIndex: ILessonNode) => void;
}

export interface ILessonNodeSelectProps extends ITreeViewOnNodeSelectProps {
  element: ILessonNode;
}

export const ItemTypes = {
  lesson: 'lesson',
  slide: 'slide',
};
/**
 * Lesson Tree Node -- lessons and slides
 * @param param0
 * @returns
 */
export const LessonTreeNode: React.FC<NodeProps> = ({
  isOpen,
  isReadOnly,
  element,
  siblingCount,
  currentBlock,
  currentLesson,
  onMenu,
  onAppend,
  moveNode,
}) => {
  const [insertionDirection, setInsertionDirection] = React.useState<
    'above' | 'below' | null
  >(null);

  // Every tree action works on the open block, so the lessons and slides of
  // another block offer none until the author opens one of its slides.
  const isInOpenBlock = element.block === currentBlock;

  const ref = useRef<HTMLDivElement>(null);
  const [{ handlerId }, drop] = useDrop<
    ILessonNode,
    void,
    { handlerId: Identifier | null }
  >({
    accept: ItemTypes.slide,
    collect(monitor) {
      if (!monitor.isOver()) {
        setInsertionDirection(null);
      }
      return {
        handlerId: monitor.getHandlerId(),
      };
    },
    hover(item: ILessonNode, monitor) {
      if (!ref.current || item.id === element.id) return;
      if (item.block !== element.block) return;

      const isLesson =
        item.type === LessonTreeNodeType.Lesson &&
        element.type === LessonTreeNodeType.Lesson;
      const isSlide =
        item.type === LessonTreeNodeType.Slide &&
        element.type === LessonTreeNodeType.Slide;

      if (!isLesson && !isSlide) return;

      if (isSlide && item.lesson !== element.lesson) return;

      const hoverBoundingRect = ref.current.getBoundingClientRect();
      const hoverMiddleY =
        (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2;
      const clientOffset = monitor.getClientOffset();
      if (!clientOffset) return;
      const hoverClientY = clientOffset.y - hoverBoundingRect.top;

      setInsertionDirection(hoverClientY < hoverMiddleY ? 'above' : 'below');

      // Calculate drag & hover indexes
      const dragIndex = isLesson ? item.lesson : item.slide;
      const hoverIndex = isLesson ? element.lesson : element.slide;
      if (typeof dragIndex !== 'number' || typeof hoverIndex !== 'number')
        return;

      // Prevent premature reorder
      const isDraggingUp = dragIndex > hoverIndex;
      const isDraggingDown = dragIndex < hoverIndex;

      if (
        (isDraggingDown && hoverClientY < hoverMiddleY) ||
        (isDraggingUp && hoverClientY > hoverMiddleY)
      ) {
        return;
      }
    },
    drop(item: ILessonNode, monitor) {
      if (!ref.current || item.id === element.id) return;

      const hoverBoundingRect = ref.current.getBoundingClientRect();
      const hoverMiddleY =
        (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2;
      const clientOffset = monitor.getClientOffset();
      if (!clientOffset) return;
      const hoverClientY = clientOffset.y - hoverBoundingRect.top;
      const insertAbove = hoverClientY < hoverMiddleY;

      // === Lesson Drop Logic ===
      if (
        item.type === LessonTreeNodeType.Lesson &&
        element.type === LessonTreeNodeType.Lesson
      ) {
        const dragLessonIndex = item.lesson;
        const hoverLessonIndex = element.lesson;
        if (dragLessonIndex === undefined || hoverLessonIndex === undefined)
          return;
        if (dragLessonIndex === hoverLessonIndex) return;

        let dropIndex = hoverLessonIndex;
        if (!insertAbove) {
          dropIndex += 1;
        }
        if (dragLessonIndex < hoverLessonIndex) {
          dropIndex -= 1;
        }
        moveNode(item, { ...element, lesson: dropIndex });
        setInsertionDirection(null);
        return;
      }

      // === Slide Drop Logic ===
      if (
        item.type === LessonTreeNodeType.Slide &&
        element.type === LessonTreeNodeType.Slide
      ) {
        if (item.lesson !== element.lesson) return;

        const dragIndex = item.slide;
        const hoverIndex = element.slide;
        if (dragIndex === undefined || hoverIndex === undefined) return;
        if (dragIndex === hoverIndex) return;

        let dropIndex = hoverIndex;
        if (!insertAbove) {
          dropIndex += 1;
        }
        if (dragIndex < hoverIndex) {
          dropIndex -= 1;
        }
        moveNode(item, { ...element, slide: dropIndex });
        setInsertionDirection(null);
        return;
      }
    },
  });

  const [{ isDragging }, drag] = useDrag({
    type: ItemTypes.slide,
    item: element,
    canDrag: isInOpenBlock && !isReadOnly,
    collect: (monitor) => ({
      isDragging: monitor.isDragging(),
    }),
  });

  const isCurrentLessonFolder =
    element.type === LessonTreeNodeType.Lesson &&
    isInOpenBlock &&
    typeof currentLesson !== 'undefined' &&
    currentLesson === element.lesson;

  // The tree library puts focus on the enclosing list item for branches.
  useLayoutEffect(() => {
    if (!isCurrentLessonFolder) return;
    const item = ref.current?.closest('[role="treeitem"]');
    item?.setAttribute('aria-current', 'true');
    return () => item?.removeAttribute('aria-current');
  }, [isCurrentLessonFolder]);

  const lesson = element.type === LessonTreeNodeType.Lesson;
  const activity = element.activity && activityMarks[element.activity];
  const actions = isInOpenBlock && !isReadOnly;
  drag(drop(ref));
  return (
    <div
      ref={ref}
      data-handler-id={handlerId}
      className={
        lesson ? 'outline-row outline-lesson' : 'outline-row outline-slide'
      }
      data-dragging={isDragging || undefined}
      data-insertion={insertionDirection}
    >
      {lesson ? (
        <ChevronRight
          size={controlSizes.smallIcon}
          className={isOpen ? 'expanded' : undefined}
          aria-hidden
        />
      ) : (
        <span aria-hidden className="slide-number">
          {(element.slide ?? 0) + 1}
        </span>
      )}
      <span className="outline-name" title={lesson ? element.name : undefined}>
        {element.name}
      </span>
      {activity && (
        <activity.Icon
          className={actions ? 'outline-activity' : undefined}
          size={controlSizes.smallIcon}
          role="img"
          aria-label={activity.name}
        />
      )}
      {actions && (
        <div
          className="outline-controls"
          onKeyDown={(event) => event.stopPropagation()}
        >
          {lesson && (
            <ToolButton
              Icon={Plus}
              variant="outline"
              label={
                isCurrentLessonFolder
                  ? 'add slide'
                  : 'Add slide in ' + element.name
              }
              hint={'Add slide to ' + element.name}
              onClick={(event) => {
                event.stopPropagation();
                onAppend(element);
              }}
            />
          )}
          <ToolButton
            Icon={Ellipsis}
            variant="outline"
            label={
              lesson ? 'lesson options' : 'slide options for ' + element.name
            }
            hint={'Options for ' + element.name}
            aria-haspopup="menu"
            onClick={(event) => {
              event.stopPropagation();
              onMenu(event.currentTarget, element, siblingCount);
            }}
          />
        </div>
      )}
    </div>
  );
};
