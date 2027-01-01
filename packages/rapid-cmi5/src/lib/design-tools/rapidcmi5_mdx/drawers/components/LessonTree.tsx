import './lesson-tree.css';
import TreeView, {
  ITreeViewOnExpandProps,
  NodeId,
} from 'react-accessible-treeview';

import {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  currentBlock,
  getReindexedPosition,
  isCourseLoading,
  navigateSlide,
} from '../../../../state/store/courseBuilderReducer';

import { AppDispatch } from '../../../../state/store/store';

//REF if we want to change colors
// import './tree-view.css';
import { useAddSlide } from '../../../../state/course/useAddSlide';
import { useCourseData } from '../../../../state/course/useCourseData';
import {
  ILessonNode,
  LessonTreeNodeType,
  outlineLabel,
} from '../../../../state/course/lessonNode';
import { ILessonNodeSelectProps, LessonTreeNode } from './LessonTreeNode';
import { CourseData, lessonMoveOn } from '@rapid-cmi5/cmi5-build-common';

import { RC5Context } from '../../../../state/course/RC5Context';
import { useRC5Prompts } from '../../../../state/dialogs/useRC5Prompts';
import { Renamer } from './Renamer';
import { type LessonRule } from '../../../../services/course/moveOnCriteria';
import { MoveOnCriteriaForm } from './MoveOnCriteriaForm';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Trophy } from 'lucide-react';
import {
  ActionMenu,
  OutlineAddButton,
  controlSizes,
  dialogLayout,
  type MenuAction,
  useToaster,
  LiveStatusRegion,
  useLiveAnnouncer,
} from '@rapid-cmi5/ui';
import { Box } from '@mui/system';
import { Paper, Popper } from '@mui/material';

/** One slot in the outline shows the first activity on the slide. */
function firstActivity(content: unknown): ILessonNode['activity'] {
  if (typeof content !== 'string') return;
  const name = /^ *:{3,}(\w+)/gm;
  for (const [, kind] of content.matchAll(name)) {
    switch (kind) {
      case 'quiz':
      case 'ctf':
      case 'codeRunner':
      case 'scenario':
      case 'consoles':
        return kind;
    }
  }
  return;
}

/** The tree needs one id for each lesson, also when blocks have equal names. */
const getLessonId = (blockIndex: number, lessonIndex: number) =>
  `lesson-${blockIndex}-${lessonIndex}`;

const getSlideId = (block: number, lesson: number, slide: number) =>
  `slide-${block}-${lesson}-${slide}`;

const getRootId = (courseId: string) => `course-${courseId}`;

export type LessonExpansion = React.MutableRefObject<NodeId[] | undefined>;

export interface SuggestedRows {
  reviewing: boolean;
  appliedPath?: string;
  rows: React.ReactNode;
  onOpenSlide: () => void;
}

interface LessonTreeViewProps {
  expansion?: LessonExpansion;
  suggested?: SuggestedRows;
  courseData?: CourseData;
  courses?: CourseData[];
  isReadOnly?: boolean;
}

function LessonTree({
  expansion,
  suggested,
  courseData,
  isReadOnly = false,
}: LessonTreeViewProps) {
  const {
    changeLesson,
    currentAuIndex,
    currentSlideIndex,
    handleReorderSlide,
    handleReorderLesson,
  } = useCourseData();

  const { changeLessonMoveOn, changeLessonName, changeSlideName, saveSlide } =
    useContext(RC5Context);

  const dispatch = useDispatch<AppDispatch>();
  const displayToaster = useToaster();
  const loading = useSelector(isCourseLoading);
  const addSlide = useAddSlide();
  const { ref: announceRef, announce } = useLiveAnnouncer();
  const [move, setMove] = useState<{
    revision: number;
    id: string;
    /** What the tree unfolds while it is on screen. */
    expanded?: NodeId[];
  }>({ revision: 0, id: '' });
  const { promptDeleteLesson, promptDeleteSlide } = useRC5Prompts();
  const currentBlockIndex = useSelector(currentBlock);
  const localExpansion = useRef<NodeId[]>();
  const navigation = useRef<HTMLElement>(null);
  const [focusedName, setFocusedName] = useState<HTMLElement | null>(null);

  const showOpenSlide = useCallback(() => {
    const nav = navigation.current;
    const row = nav?.querySelector('[aria-current="page"] > .outline-row');
    if (!nav || !row) return;
    const visible = nav.getBoundingClientRect();
    const selected = row.getBoundingClientRect();
    if (selected.top < visible.top) nav.scrollTop += selected.top - visible.top;
    else if (selected.bottom > visible.bottom)
      nav.scrollTop += selected.bottom - visible.bottom;
  }, []);
  // Only a change of selection should interrupt browsing the outline.
  useLayoutEffect(showOpenSlide, [
    showOpenSlide,
    currentBlockIndex,
    currentAuIndex,
    currentSlideIndex,
  ]);
  const expandedLessons = expansion ?? localExpansion;

  const [menuNode, setMenuNode] = useState<ILessonNode | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [options, setOptions] = useState<{
    anchor: HTMLElement;
    node: ILessonNode;
    count: number;
  } | null>(null);
  const [moveOnCriteriaForm, setMoveOnCriteriaForm] =
    useState<ILessonNode | null>(null);
  // The tree clears a selection only when it renders again, so a refused
  // selection renders it to let the author pick the same slide again.
  const [, renderTreeAgain] = useReducer((count: number) => count + 1, 0);
  const lessonForRule =
    moveOnCriteriaForm?.lesson !== undefined &&
    moveOnCriteriaForm.block !== undefined
      ? courseData?.blocks?.[moveOnCriteriaForm.block]?.aus?.[
          moveOnCriteriaForm.lesson
        ]
      : undefined;
  const handleMoveOn = (
    moveOn: LessonRule | undefined,
    label: string,
    slideDwellSeconds: number,
  ) => {
    if (moveOnCriteriaForm) {
      changeLessonMoveOn(moveOn, moveOnCriteriaForm, slideDwellSeconds);
    }
    setMoveOnCriteriaForm(null);
    displayToaster({
      message: `Move On Criteria: ${label}`,
      severity: 'success',
    });
  };

  const handleRename = (newName: string, element: ILessonNode) => {
    if (element.type === LessonTreeNodeType.Slide) {
      changeSlideName(newName, element);
    } else if (element.type === LessonTreeNodeType.Lesson) {
      // Prevent renaming a lesson to a name already used by another lesson in
      // the same block (case-insensitive). The two would share one cmi5 id, and
      // the course could not be exported.
      const blockIndex =
        typeof element.block === 'number' ? element.block : currentBlockIndex;
      const lessonIndex = element.lesson;
      const normalized = newName.trim().toLowerCase();
      const isDuplicate = courseData?.blocks?.[blockIndex]?.aus?.some(
        (au, index) =>
          index !== lessonIndex &&
          au.auName?.trim().toLowerCase() === normalized,
      );
      if (isDuplicate) {
        displayToaster({
          message: 'A lesson with this name already exists',
          severity: 'error',
        });
        return;
      }
      changeLessonName(newName, element);
    }
  };

  const insertSlide = async (element: ILessonNode) => {
    if (
      loading ||
      element.block == null ||
      element.lesson == null ||
      !saveSlide()
    )
      return;
    const insertionPoint =
      element.slide === undefined ? undefined : element.slide + 1;
    await addSlide({
      blockIndex: element.block,
      auIndex: element.lesson,
      insertionPoint,
    });
  };

  /**
   * Loads slide and lesson if applicable
   * @param param0
   */
  const handleNodeSelect = ({ element }: ILessonNodeSelectProps) => {
    if (
      element.type === LessonTreeNodeType.Slide &&
      typeof element.block !== 'undefined' &&
      typeof element.lesson !== 'undefined'
    ) {
      if (!saveSlide()) {
        renderTreeAgain();
        return;
      }
      suggested?.onOpenSlide();
      if (
        currentBlockIndex !== element.block ||
        currentAuIndex !== element.lesson
      ) {
        changeLesson(element.block, element.lesson, element.slide);
      } else {
        if (typeof element.slide !== 'undefined') {
          dispatch(navigateSlide(element.slide));
        }
      }
    }
  };

  const handleNodeExpand = ({ treeState }: ITreeViewOnExpandProps) => {
    expandedLessons.current = Array.from(treeState.expandedIds);
    if (isUnfolding.current) showOpenSlide();
    isUnfolding.current = false;
  };

  const handleCancel = () => {
    setMenuAnchor(null);
  };

  const treeData = useMemo<ILessonNode[]>(() => {
    if (courseData && courseData.blocks) {
      const theLessons: string[] = [];
      const theTreeData = [];

      const theCourse = {
        id: getRootId(courseData.courseId),
        name: courseData.courseTitle,
        children: theLessons,
        parent: null,
        isBranch: true,
        type: LessonTreeNodeType.Course,
      };

      let theSlidesChildren: string[] = [];
      theTreeData.push(theCourse);

      for (let i = 0; i < courseData.blocks.length; i++) {
        const currentBlock = courseData.blocks[i];
        if (!currentBlock || !currentBlock.aus) {
          continue; // Skip this block if it doesn't have aus
        }
        for (let j = 0; j < currentBlock.aus.length; j++) {
          theSlidesChildren = [];
          const lessonId = getLessonId(i, j);
          const currentAu = currentBlock.aus[j];
          if (!currentAu || !currentAu.slides) {
            continue; // Skip this AU if it doesn't have slides
          }

          const lesson = {
            id: lessonId,
            name: currentAu.auName,
            children: theSlidesChildren,
            parent: getRootId(courseData.courseId),
            isBranch: true,
            type: LessonTreeNodeType.Lesson,
            block: i,
            lesson: j,
          };
          theLessons.push(lessonId);
          theTreeData.push(lesson);

          const theSlides = currentAu.slides;
          for (let k = 0; k < theSlides.length; k++) {
            const slideId = getSlideId(i, j, k);
            theSlidesChildren.push(slideId);
            theTreeData.push({
              id: slideId,
              name: theSlides[k].slideTitle,
              children: [],
              parent: lessonId,
              isBranch: false,
              type: LessonTreeNodeType.Slide,
              lesson: j,
              block: i,
              slide: k,
              isOnlySlide: theSlides.length <= 1,
              activity: firstActivity(theSlides[k].content),
            });
          }
        }
      }
      return theTreeData;
    }
    return [];
  }, [courseData]);

  const hasRow = useMemo(() => {
    const ids = new Set(treeData.map((node) => node.id));
    return (id: NodeId) => ids.has(id);
  }, [treeData]);
  // The tree also looks up previously expanded lessons when comparing expansions.
  const lessonIds = treeData[0]?.children ?? [];
  // A new controlled array replays the expansion over the author's own folds.
  const expansionRequest = move.expanded?.every(hasRow)
    ? move.expanded
    : undefined;
  const expandedIds = () =>
    (expandedLessons.current ?? lessonIds).filter(hasRow);

  // The lesson of a slide that opens is unfolded, and the author can fold it again.
  const openLesson = getLessonId(currentBlockIndex, currentAuIndex);
  const openPath =
    courseData?.blocks?.[currentBlockIndex]?.aus?.[currentAuIndex]?.slides?.[
      currentSlideIndex
    ]?.filepath;
  const shownPath = useRef<string>();
  const isUnfolding = useRef(false);
  useLayoutEffect(() => {
    if (!openPath || openPath === shownPath.current) return;
    shownPath.current = openPath;
    const expanded = expandedLessons.current?.filter(hasRow);
    if (!expanded || expanded.includes(openLesson) || !hasRow(openLesson))
      return;
    isUnfolding.current = true;
    setMove((last) => ({ ...last, expanded: [...expanded, openLesson] }));
  }, [openPath, openLesson, expandedLessons, hasRow]);

  // The tree stores focus and expansion by position. Recreate it with the
  // new positions even if two successive moves end at the same index.
  const finishMove = (
    id: string,
    name: string,
    index: number,
    count: number,
  ) => {
    setMove(({ revision }) => ({ revision: revision + 1, id }));
    announce(`${name} moved to position ${index + 1} of ${count}.`);
  };

  const moveNode = (drag: ILessonNode, hover: ILessonNode) => {
    // Every reorder works on the open block.
    if (drag.block !== currentBlockIndex || hover.block !== currentBlockIndex) {
      return;
    }

    const lessons = courseData?.blocks[currentBlockIndex]?.aus;
    if (!lessons) return;
    if (
      drag.type === LessonTreeNodeType.Lesson &&
      hover.type === LessonTreeNodeType.Lesson
    ) {
      if (drag.lesson === undefined || hover.lesson === undefined) return;
      if (drag.lesson === hover.lesson) return;
      const from = drag.lesson;
      const to = hover.lesson;
      const expanded = new Set(expandedIds());
      expandedLessons.current = treeData.flatMap((node) => {
        if (!expanded.has(node.id)) return [];
        if (node.block !== currentBlockIndex || node.lesson === undefined)
          return [node.id];
        return [
          getLessonId(
            currentBlockIndex,
            getReindexedPosition(node.lesson, from, to),
          ),
        ];
      });
      handleReorderLesson(from, to);
      finishMove(
        getLessonId(currentBlockIndex, to),
        outlineLabel(drag),
        to,
        lessons.length,
      );
      return;
    }

    // === Slide Reordering (within same lesson) ===
    if (
      drag.type === LessonTreeNodeType.Slide &&
      hover.type === LessonTreeNodeType.Slide &&
      drag.lesson === hover.lesson
    ) {
      if (
        drag.lesson === undefined ||
        drag.slide === undefined ||
        hover.slide === undefined
      )
        return;

      if (drag.slide === hover.slide) return;

      if (
        handleReorderSlide(drag.lesson, drag.lesson, drag.slide, hover.slide)
      ) {
        finishMove(
          getSlideId(currentBlockIndex, drag.lesson, hover.slide),
          outlineLabel(drag),
          hover.slide,
          lessons[drag.lesson].slides.length,
        );
      }
    }
  };

  const menuItems = ({
    anchor,
    node,
    count,
  }: NonNullable<typeof options>): MenuAction[] => {
    const lesson = node.type === LessonTreeNodeType.Lesson;
    const position = lesson ? node.lesson : node.slide;
    const move = (step: number) => {
      if (position === undefined) return;
      const next = position + step;
      if (next < 0 || next >= count) return;
      moveNode(
        node,
        lesson ? { ...node, lesson: next } : { ...node, slide: next },
      );
    };
    const items: MenuAction[] = [];
    items.push({
      id: 'add',
      label: lesson ? 'Add Slide' : 'Add slide after',
      disabledReason: loading ? 'The course is loading' : undefined,
      Icon: Plus,
      onSelect: () => insertSlide(node),
    });
    items.push({
      id: 'rename',
      label: lesson ? 'Rename Lesson' : 'Rename Slide',
      Icon: Pencil,
      onSelect: () => {
        setMenuAnchor(
          anchor
            .closest('.outline-row')
            ?.querySelector<HTMLElement>('.outline-name') ?? anchor,
        );
        setMenuNode(node);
      },
    });
    if (lesson)
      items.push({
        id: 'criteria',
        label: 'Move On Criteria',
        Icon: Trophy,
        onSelect: () => setMoveOnCriteriaForm(node),
      });
    items.push(
      {
        id: 'up',
        label: 'Move up',
        Icon: ArrowUp,
        disabledReason: position === 0 ? 'Already first' : undefined,
        onSelect: () => move(-1),
      },
      {
        id: 'down',
        label: 'Move down',
        Icon: ArrowDown,
        disabledReason: position === count - 1 ? 'Already last' : undefined,
        onSelect: () => move(1),
      },
      {
        id: 'delete',
        label: lesson ? 'Delete Lesson' : 'Delete Slide',
        Icon: Trash2,
        danger: true,
        disabledReason:
          lesson && count <= 1
            ? courseData && courseData.blocks.length > 1
              ? 'This is the only lesson in this section'
              : 'A course needs at least one lesson'
            : node.isOnlySlide
              ? 'A lesson needs one slide'
              : undefined,
        onSelect: () => {
          if (node.lesson === undefined || node.block !== currentBlockIndex)
            return;
          if (lesson) promptDeleteLesson(node.name, node.lesson, node.block);
          else if (!node.isOnlySlide && node.slide !== undefined)
            promptDeleteSlide(node.lesson, node.slide);
        },
      },
    );
    return items;
  };

  return (
    <Box
      component="nav"
      ref={navigation}
      aria-label="Lesson Navigation"
      className="lesson-navigation"
      onFocusCapture={({ target }) => {
        const name = target
          .closest('[role="treeitem"]')
          ?.querySelector<HTMLElement>('.outline-name');
        if (name && name.scrollHeight > name.clientHeight) setFocusedName(name);
      }}
      onBlurCapture={() => setFocusedName(null)}
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape') setFocusedName(null);
      }}
    >
      <Popper
        open={!!focusedName}
        anchorEl={focusedName}
        placement="right"
        sx={{ pointerEvents: 'none', zIndex: 'tooltip' }}
      >
        <Paper
          sx={{ p: 1, maxWidth: dialogLayout.tray, overflowWrap: 'anywhere' }}
        >
          {focusedName?.title}
        </Paper>
      </Popper>
      <LiveStatusRegion announceRef={announceRef} />
      <DndProvider backend={HTML5Backend}>
        <>
          {/* only show the tree when there is data to show to prevent errors while in process of switching repos - tree not yet filled in */}
          {treeData.length > 1 && (
            <div className="directory">
              <TreeView
                key={[
                  move.revision,
                  lessonIds.join(','),
                  suggested?.appliedPath,
                ].join('/')}
                focusedId={hasRow(move.id) ? move.id : undefined}
                data={treeData}
                aria-label="directory tree"
                data-testid="course-tree"
                onNodeSelect={handleNodeSelect}
                onExpand={handleNodeExpand}
                defaultExpandedIds={expandedIds()}
                expandedIds={expansionRequest}
                selectedIds={[]}
                nodeRenderer={({
                  element,
                  isBranch,
                  isExpanded,
                  getNodeProps,
                  setsize,
                  posinset,
                }) => {
                  const node: ILessonNode = element;
                  const lastSlide = !isBranch && posinset === setsize;
                  const appendTo =
                    lastSlide && !isReadOnly && node.block === currentBlockIndex
                      ? treeData.find((parent) => parent.id === element.parent)
                      : undefined;
                  const siblingCount =
                    isBranch && node.block !== undefined
                      ? (courseData?.blocks[node.block]?.aus.length ?? 0)
                      : setsize;
                  const current =
                    !isBranch &&
                    node.block === currentBlockIndex &&
                    node.lesson === currentAuIndex &&
                    node.slide === currentSlideIndex;
                  return (
                    <>
                      <div
                        {...getNodeProps()}
                        aria-current={
                          current && !suggested?.reviewing ? 'page' : undefined
                        }
                      >
                        <LessonTreeNode
                          siblingCount={siblingCount}
                          key={
                            element.id.toString() +
                            '/' +
                            (element.parent || 0).toString()
                          }
                          data-testid={
                            'slide-node-' +
                            element.id.toString() +
                            '/' +
                            (element.parent || 0).toString()
                          }
                          isOpen={isExpanded}
                          element={element}
                          isReadOnly={isReadOnly}
                          currentBlock={currentBlockIndex}
                          currentLesson={currentAuIndex}
                          onMenu={(anchor, node, count) =>
                            setOptions({ anchor, node, count })
                          }
                          onAppend={insertSlide}
                          moveNode={moveNode}
                        />
                      </div>
                      {appendTo && (
                        <OutlineAddButton
                          type="button"
                          aria-label={'Add slide to ' + appendTo.name}
                          onKeyDown={(event) => event.stopPropagation()}
                          onClick={async (event) => {
                            event.stopPropagation();
                            await insertSlide(appendTo);
                          }}
                        >
                          <Plus size={controlSizes.smallIcon} aria-hidden />
                          Add slide
                        </OutlineAddButton>
                      )}
                    </>
                  );
                }}
              />
              {options && (
                <ActionMenu
                  label={outlineLabel(options.node)}
                  anchorEl={options.anchor}
                  groups={[
                    {
                      label:
                        options.node.type === LessonTreeNodeType.Lesson &&
                        options.node.block === currentBlockIndex &&
                        options.node.lesson === currentAuIndex
                          ? 'Current lesson'
                          : undefined,
                      items: menuItems(options),
                    },
                  ]}
                  onClose={() => setOptions(null)}
                />
              )}
              {menuAnchor && (
                <Renamer
                  anchor={menuAnchor}
                  element={menuNode}
                  onClose={handleCancel}
                  onSave={handleRename}
                />
              )}
              {moveOnCriteriaForm && (
                <MoveOnCriteriaForm
                  handleCloseModal={() => {
                    setMoveOnCriteriaForm(null);
                  }}
                  handleModalAction={handleMoveOn}
                  currentMoveOn={lessonMoveOn(lessonForRule)}
                  currentSlideDwellSeconds={lessonForRule?.slideDwellSeconds}
                />
              )}
            </div>
          )}
        </>
      </DndProvider>
      {suggested?.rows}
    </Box>
  );
}

export default LessonTree;
