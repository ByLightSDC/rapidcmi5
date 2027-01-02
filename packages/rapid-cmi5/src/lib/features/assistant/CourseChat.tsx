import { isEqual } from 'lodash';
import { PlanActions, PlanRow } from './LessonPlan';
import { LessonLines } from './LessonLines';
import { useState } from 'react';
import { Box, Button, ButtonBase, TextField } from '@mui/material';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { chatLayout, ToolButton } from '@rapid-cmi5/ui';
import { ChatDetails } from './ChatTurn';
import { LessonNotices } from './LessonNotices';
import { LessonLabs } from './LessonLabs';
import {
  doneWriting,
  finishedSlides,
  keptSlides,
  type CourseRun,
} from './useCourseDraft';
import type { useCourseConversation } from './useLessonFlow';

function CoursePlan({
  run,
  conversation,
  onWrite,
  onSettings,
  onDiscard,
}: {
  run: CourseRun;
  conversation: ReturnType<typeof useCourseConversation>;
  onWrite: () => void;
  onSettings: () => void;
  onDiscard: () => void;
}) {
  const [editing, edit] = useState<number>();
  const [search, searchFor] = useState<number>();
  const [words, setWords] = useState('');
  const { items, setItems, patch } = run;
  const [original] = useState(items);
  const move = (from: number, to: number) => {
    const updated = items.slice();
    updated.splice(to, 0, ...updated.splice(from, 1));
    setItems(updated);
    edit(to);
    searchFor(undefined);
  };
  return (
    <Box sx={chatLayout.turn}>
      {items.map(({ outline, lab, placeholder }, i) => {
        const labSlide = outline.slides.find((s) => s.practice === 'lab');
        const pick = () => {
          setWords(lab?.name ?? labSlide?.title ?? '');
          searchFor(i);
        };
        return (
          <Box key={i}>
            {editing === i ? (
              <Box sx={{ display: 'grid', gap: 1, py: 1 }}>
                <TextField
                  autoFocus
                  size="small"
                  label="Lesson title"
                  value={outline.title}
                  onChange={(e) =>
                    patch(i, { outline: { ...outline, title: e.target.value } })
                  }
                />
                <TextField
                  size="small"
                  label="Goal"
                  value={outline.goal}
                  onChange={(e) =>
                    patch(i, { outline: { ...outline, goal: e.target.value } })
                  }
                />
                <Box sx={chatLayout.choices}>
                  <ToolButton
                    compact
                    Icon={ArrowUp}
                    label="Move up"
                    disabled={!i}
                    onClick={() => move(i, i - 1)}
                  />
                  <ToolButton
                    compact
                    Icon={ArrowDown}
                    label="Move down"
                    disabled={i === items.length - 1}
                    onClick={() => move(i, i + 1)}
                  />
                  <ToolButton
                    compact
                    Icon={Trash2}
                    label="Remove lesson"
                    disabled={items.length === 1}
                    onClick={() => {
                      setItems(items.filter((_, j) => j !== i));
                      edit(undefined);
                      searchFor(undefined);
                    }}
                  />
                  <Button size="small" onClick={() => edit(undefined)}>
                    Done
                  </Button>
                </Box>
              </Box>
            ) : (
              <PlanRow
                index={i}
                title={outline.title}
                goal={outline.goal}
                onEdit={() => edit(i)}
                detail={
                  <>
                    {outline.slides.length}{' '}
                    {outline.slides.length === 1 ? 'slide' : 'slides'}
                    {outline.slides.some((s) => s.practice === 'quiz')
                      ? ', quiz'
                      : ''}
                    {labSlide && (
                      <>
                        ,{' '}
                        <ButtonBase onClick={pick}>
                          {lab
                            ? 'lab “' + lab.name + '”'
                            : placeholder
                              ? 'Leave a place for the lab'
                              : 'Choose a lab'}
                        </ButtonBase>
                      </>
                    )}
                  </>
                }
              />
            )}
            {search === i && (
              <>
                <TextField
                  label="Lab name"
                  autoFocus
                  size="small"
                  value={words}
                  onChange={(event) => setWords(event.target.value)}
                />
                <LessonLabs
                  words={words}
                  onSettings={onSettings}
                  onResults={() => undefined}
                  onChoose={(name, chosen) => {
                    patch(i, {
                      lab: chosen,
                      placeholder: !chosen && name !== 'No lab',
                      outline:
                        name === 'No lab'
                          ? {
                              ...outline,
                              slides: outline.slides.map((s) =>
                                s.practice === 'lab'
                                  ? { ...s, practice: undefined }
                                  : s,
                              ),
                            }
                          : outline,
                    });
                    searchFor(undefined);
                  }}
                />
              </>
            )}
          </Box>
        );
      })}
      <Button
        size="small"
        sx={{ alignSelf: 'flex-start' }}
        startIcon={<Plus />}
        onClick={() => {
          setItems([
            ...items,
            {
              outline: {
                title: '',
                goal: '',
                slides: [
                  { title: 'Practice', goal: 'Practise the lesson goal.' },
                ],
              },
              omitted: [],
              reviews: {},
            },
          ]);
          edit(items.length);
        }}
      >
        Add lesson
      </Button>
      <Box sx={chatLayout.hint}>
        Writing a whole course can use much of your assistant’s limit. If it
        stops, the finished slides stay here.
      </Box>
      {!run.accepted && (
        <>
          <Box sx={chatLayout.answer}>Where should the lessons go?</Box>
          <ButtonBase sx={chatLayout.row} onClick={() => run.accept(true)}>
            Add lessons to {conversation.course}
          </ButtonBase>
          <ButtonBase
            sx={chatLayout.row}
            onClick={() => conversation.newCourse?.(run.request)}
          >
            Make a new course
          </ButtonBase>
        </>
      )}
      <PlanActions
        changed={!isEqual(original, items)}
        onDiscard={onDiscard}
        onWrite={run.accepted ? onWrite : undefined}
        disabled={
          !items.length ||
          items.some(
            ({ outline }) => !outline.title.trim() || !outline.goal.trim(),
          )
        }
      />
    </Box>
  );
}

export function CourseChat({
  run,
  conversation,
  working,
  onShow,
  showApplied,
  onSettings,
  onDiscard,
  busy,
}: {
  run: CourseRun;
  conversation: ReturnType<typeof useCourseConversation>;
  working: boolean;
  busy: boolean;
  showApplied?: (path: string) => void;
  onShow: (slide: number, lesson: number) => void;
  onSettings: () => void;
  onDiscard: () => void;
}) {
  const { stage, items, turn, patch } = run;
  const { input, write } = conversation;
  if (!stage) return null;
  if (stage === 'length')
    return (
      <>
        {['30 minutes', '1 hour', '2 hours', 'You decide'].map((text) => (
          <ButtonBase
            key={text}
            sx={chatLayout.row}
            onClick={() => input(text)}
          >
            {text}
          </ButtonBase>
        ))}
      </>
    );
  if (stage === 'plan')
    return items.length ? (
      <Box
        component="fieldset"
        disabled={working}
        sx={{ m: 0, p: 0, border: 0, minWidth: 0 }}
      >
        <CoursePlan
          run={run}
          conversation={conversation}
          onWrite={() => write(0, 'Write it')}
          onDiscard={onDiscard}
          onSettings={onSettings}
        />
      </Box>
    ) : null;
  const next = items.findIndex((item) => !doneWriting(item));
  const remaining = items.flatMap((item, i) =>
    !item.applied &&
    !item.declined &&
    doneWriting(item) &&
    keptSlides(item).length
      ? [i]
      : [],
  );
  return (
    <>
      {stage === 'ready' && remaining.length > 0 && (
        <Box sx={chatLayout.answer}>The course is ready to review.</Box>
      )}
      <ChatDetails
        text={'Plan, ' + items.length + ' lessons'}
        steps={items.map((item) => item.outline.title)}
      >
        {items.map(
          ({ outline, applied }, i) =>
            !applied && (
              <TextField
                key={i}
                size="small"
                label={'Lesson ' + (i + 1) + ' title'}
                value={outline.title}
                onChange={(e) => {
                  const updated = { ...outline, title: e.target.value };
                  const draft = items[i].draft;
                  patch(i, {
                    outline: updated,
                    draft: draft && { ...draft, outline: updated },
                  });
                }}
              />
            ),
        )}
      </ChatDetails>
      {items.map((item, i) => {
        const finished = finishedSlides(item);
        if (item.declined)
          return (
            <Box key={i} sx={chatLayout.suggestion} data-settled>
              <span>{item.outline.title}</span>
              <span>Declined</span>
              <Button
                size="small"
                disabled={busy}
                onClick={() => patch(i, { declined: false })}
              >
                Undo
              </Button>
            </Box>
          );
        if (!item.draft) return null;
        const title = item.outline.title;
        const lab = item.outline.slides.findIndex((s) => s.practice === 'lab');
        if (item.applied)
          return (
            <Box key={i}>
              <LessonNotices
                lessonName={items.length > 1 ? title : undefined}
                reviews={item.reviews}
                kept={keptSlides(item)}
                omitted={item.omitted}
                applied={item.applied}
                show={(index) => onShow(index, i)}
                showApplied={showApplied}
              />
              <Box sx={chatLayout.suggestion} data-settled>
                <span>{title}</span>
                <span>Applied</span>
              </Box>
            </Box>
          );
        return (
          <Box key={i}>
            <LessonLines
              lessonName={items.length > 1 ? title : undefined}
              draft={item.draft}
              reviews={item.reviews}
              finished={finished}
              kept={keptSlides(item)}
              omitted={item.omitted}
              writing={turn?.index === i}
              busy={busy}
              canAsk={!working && !busy}
              show={(index) => onShow(index, i)}
              retry={(index, drop) =>
                write(
                  i,
                  drop ? 'Leave the question out' : 'Try again',
                  index,
                  drop
                    ? 'Leave the faulty question out and keep the other questions.'
                    : undefined,
                )
              }
              decline={() => {
                item.session?.close();
                patch(i, { declined: true, session: undefined });
                if (run.changing?.lesson === i) run.change(undefined);
                if (run.selected?.lesson === i) run.select(undefined);
              }}
            />
            {(!turn || (turn.index === i && turn.target === lab)) &&
              doneWriting(item) &&
              lab >= 0 &&
              !item.omitted.includes(lab) &&
              item.reviews[lab]?.needsSteps && (
                <Box sx={chatLayout.answer}>
                  In {title}, what do learners do in “
                  {item.lab?.name ?? item.outline.slides[lab].title}”?
                  <Button
                    size="small"
                    disabled={working}
                    onClick={() =>
                      run.change({ lesson: i, slide: lab, steps: true })
                    }
                  >
                    Add the steps
                  </Button>
                </Box>
              )}
          </Box>
        );
      })}
      {run.undoable.map((lessons) => (
        <Button
          key={lessons[0].dirPath}
          size="small"
          sx={{ alignSelf: 'flex-start' }}
          disabled={busy}
          onClick={() => run.undo(lessons)}
        >
          Undo{' '}
          {lessons.length === 1
            ? lessons[0].auName
            : lessons.length + ' lessons'}
        </Button>
      ))}
      {!working && !turn && next >= 0 && (
        <Box sx={chatLayout.notice}>
          <span>
            Lesson {next + 1} of {items.length}.{' '}
            {finishedSlides(items[next]).length} of{' '}
            {items[next].outline.slides.length} slides finished.
          </span>
          <Button
            disabled={busy}
            size="small"
            onClick={() => write(next, 'Continue')}
          >
            Continue
          </Button>
        </Box>
      )}
      {!working && remaining.length > 1 && (
        <Button
          disabled={busy}
          sx={{ alignSelf: 'flex-start' }}
          variant="contained"
          size="small"
          onClick={() => run.apply(remaining)}
        >
          Apply {remaining.length} lessons
        </Button>
      )}
    </>
  );
}
