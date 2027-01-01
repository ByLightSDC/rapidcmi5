import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import GlobalStyles from '@mui/material/GlobalStyles';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { visuallyHidden } from '@mui/utils';
import type { AssistantApi, AssistantId } from '@rapid-cmi5/cmi5-build-common';
import { chatLayout, ToolButton } from '@rapid-cmi5/ui';
import { Plus, X } from 'lucide-react';
import { useLessonFlow, type CourseEntry } from './useLessonFlow';
import { ChatDetails, ChatTurn, problemText } from './ChatTurn';
import type { ChatEdit } from './chatTurns';
import { LessonLabs } from './LessonLabs';
import { CourseChat } from './CourseChat';
import { LessonNotices } from './LessonNotices';
import { LessonPlan } from './LessonPlan';
import { useLessonRequests, type Lesson } from './useLesson';
import { MessageBox } from './MessageBox';
import { useAssistantChat } from './useAssistantChat';
import { useInstalledAssistants } from './useInstalledAssistants';
import { useSlideSelection } from './useSlideSelection';

const limits: Record<AssistantId, string> = {
  codex:
    'The assistant suggests edits here. What you ask and the slides it reads go to Codex.',
  claude:
    'The assistant suggests edits here. What you ask and the slides it reads go to Claude.',
};
const packages: Record<AssistantId, string> = {
  claude: '@anthropic-ai/claude-code',
  codex: '@openai/codex',
};

const slideStarters = [
  'Make this slide easier to read',
  'Write three quiz questions about it',
  'Check this lesson for mistakes',
];
const courseStarters = [
  'What is missing in this course?',
  'Check the course for mistakes',
];
const askAgainText = 'The slide has changed. Suggest it again.';

/** How far from the end the author can be and still follow it, in pixels. */
const endReach = 24;

function NothingInstalled({ onLook }: { onLook: () => void }) {
  const id = useId();
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  return (
    <Box sx={chatLayout.missing}>
      <Typography component="h3" variant="h3" sx={chatLayout.heading}>
        No assistant found
      </Typography>
      <Box component="p" sx={chatLayout.hint}>
        The chat works with Claude or Codex when one of them is installed on
        this computer.
      </Box>
      <Box sx={chatLayout.choices}>
        <Button size="small" variant="contained" onClick={onLook}>
          Check again
        </Button>
        <Button
          size="small"
          variant="outlined"
          aria-expanded={isHelpOpen}
          aria-controls={id}
          onClick={() => setIsHelpOpen(!isHelpOpen)}
        >
          How to install
        </Button>
      </Box>
      <Box
        id={id}
        hidden={!isHelpOpen}
        sx={{ ...chatLayout.answer, ...chatLayout.help }}
      >
        <p>
          Run one of these commands in a terminal and sign in there. Then choose
          Check again.
        </p>
        {Object.values(packages).map((name) => (
          <pre key={name}>
            <code>
              npm install -g <span>{name}</span>
            </code>
          </pre>
        ))}
      </Box>
    </Box>
  );
}

export interface AssistantChatProps {
  api: AssistantApi;
  lesson?: Lesson;
  onShowLesson?: (index?: number, lessonIndex?: number) => void;
  courseStart?: CourseEntry;
  onNewCourse?: (request: string) => void;
  onShowApplied?: (path: string) => void;
  course?: string;
  onLabSettings?: () => void;
  /** A hidden chat keeps its conversation. */
  isOpen: boolean;
  /** The slide that is open. Two slides can have the same title, but not the same key. */
  slide?: { mark: number; key: string };
  /** The edit that waits on a slide or was applied there. */
  edit: ChatEdit | null;
  /** Brings the author to the suggested edit. */
  onShowEdit: () => void;
  onWorkingChange?: (isWorking: boolean) => void;
  /** Hides the chat. It is given only while no other way to do that is in sight. */
  onHide?: () => void;
}

/**
 * The chat with an assistant that suggests edits. It knows the assistants only
 * through the given connection, so any host that has one can show it.
 */
export function AssistantChat({
  api,
  lesson,
  onShowLesson,
  courseStart,
  onNewCourse,
  onShowApplied,
  course,
  onLabSettings,
  isOpen,
  slide,
  edit,
  onShowEdit,
  onWorkingChange,
  onHide,
}: AssistantChatProps) {
  const titleId = useId();
  const { installed, assistant, look, choose } = useInstalledAssistants(
    api,
    isOpen,
  );
  const chat = useAssistantChat(api, edit);
  const { turns, stop } = chat;
  const { hasSelection, take, giveBack } = useSlideSelection(
    isOpen,
    slide?.mark,
  );
  const run = lesson?.course;
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(true);

  const last = turns[turns.length - 1];
  const isWorking = last?.state === 'working';
  const searches = useLessonRequests(
    lesson,
    isWorking ? last.answer : undefined,
    last?.message.text,
  );
  const plan = lesson?.plan;
  const {
    draft,
    setDraft,
    conversation,
    canAsk,
    begin,
    chooseLab,
    findLab,
    labName,
    start,
    write,
    continueLesson,
    tryAgain,
    askOther,
    restart,
    labIndex,
    addSteps,
    step,
    labSearch,
  } = useLessonFlow({
    chat,
    lesson,
    assistant: assistant?.id,
    course,
    courseStart,
    onNewCourse,
    take,
    giveBack,
    choose,
    focus: () => {
      isAtEnd.current = true;
      box.current?.focus();
    },
  });
  const count = run?.stage
    ? run.items.reduce(
        (sum, item) =>
          sum + (item.draft?.slides.filter((s) => s.markdown).length ?? 0),
        0,
      )
    : (lesson?.finished.length ?? 0);
  const next =
    lesson?.draft?.slides.findIndex((slide) => !slide.markdown) ?? -1;
  const changing = lesson?.changing;
  const target = lesson?.target;
  const activity = run?.stage
    ? isWorking
      ? conversation.activity
      : undefined
    : plan && lesson?.draft && isWorking && target !== 'question'
      ? target !== undefined
        ? 'Changing slide ' + (target + 1)
        : next < 0
          ? 'Checking the lesson'
          : 'Writing slide ' + (next + 1) + ', ' + plan.slides[next].title
      : undefined;
  const isMissing = installed?.length === 0 && !last;

  useEffect(() => {
    if (isOpen) box.current?.focus();
  }, [isOpen, isMissing, changing, run?.changing]);
  useEffect(() => {
    if (!courseStart || !assistant) return;
    // The empty slide focuses its editor when the course finishes loading.
    const frame = requestAnimationFrame(() => box.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [courseStart, assistant]);
  useEffect(() => onWorkingChange?.(isWorking), [isWorking, onWorkingChange]);

  // The conversation follows its end, unless the author reads further up.
  useLayoutEffect(() => {
    const element = log.current;
    if (element && isAtEnd.current) element.scrollTop = element.scrollHeight;
  }, [turns, draft, isOpen, installed, plan, lesson?.draft, run?.items]);

  // An answer is read aloud once, when it is complete.
  const [announcement, setAnnouncement] = useState('');
  const announced = useRef<string>();
  const announcedSlides = useRef(0);
  useEffect(() => {
    if (!count) announcedSlides.current = 0;
    if (!last) return setAnnouncement('');
    const news = [last.id, last.state, last.problem?.message, count].join();
    if (news === announced.current) return;
    announced.current = news;
    const answers = log.current?.querySelectorAll('[data-answer]');
    const added = count > announcedSlides.current;
    announcedSlides.current = count;
    const parts = isWorking
      ? added
        ? ['Slide ' + count + ' is ready.']
        : []
      : [
          last.text && answers?.[answers.length - 1]?.textContent,
          last.suggestion && 'It suggests a change of the slide.',
          last.state === 'stopped' && 'Stopped.',
          last.problem && problemText(last.problem),
        ];
    setAnnouncement(parts.filter(Boolean).join(' '));
  }, [last, isWorking, count]);

  // Only these failures are about the account, so the other assistant can still answer.
  const isRefused =
    last?.state === 'failed' &&
    (last.problem?.kind === 'notSignedIn' ||
      last.problem?.kind === 'limitReached');
  const other = isRefused
    ? installed?.find(({ id, problem }) => id !== assistant?.id && !problem)
    : undefined;

  const starters = slide ? slideStarters : courseStarters;
  const limit = assistant && limits[assistant.id];
  return (
    <Box component="section" aria-labelledby={titleId} sx={chatLayout.panel}>
      <GlobalStyles styles={chatLayout.selectionStyle} />
      <Box sx={chatLayout.header}>
        <Typography component="h2" id={titleId} sx={chatLayout.title}>
          Chat
        </Typography>
        <ToolButton compact Icon={Plus} label="New chat" onClick={restart} />
        {onHide && (
          <ToolButton compact Icon={X} label="Hide chat" onClick={onHide} />
        )}
      </Box>
      <Box
        ref={log}
        role="log"
        aria-live="off"
        aria-label="Conversation"
        aria-busy={!installed || isWorking}
        tabIndex={0}
        sx={chatLayout.log}
        onScroll={({ currentTarget: element }) => {
          const { scrollHeight, scrollTop, clientHeight } = element;
          isAtEnd.current = scrollHeight - scrollTop - clientHeight < endReach;
        }}
      >
        {searches.map(({ id, words, respond }) => (
          <LessonLabs
            key={id}
            quiet
            words={words}
            onResults={respond}
            onChoose={() => undefined}
            onSettings={() => undefined}
          />
        ))}
        {isMissing && <NothingInstalled onLook={look} />}
        {!last && !plan && !run?.stage && limit && (
          <Box sx={chatLayout.start}>
            <Typography component="h3" variant="h3" sx={chatLayout.heading}>
              What should we work on?
            </Typography>
            <Box component="p" sx={chatLayout.hint}>
              {slide
                ? 'I can see this slide and the rest of the course.'
                : 'Open a slide to get suggestions on it.'}
            </Box>
            <ButtonBase sx={chatLayout.row} onClick={() => begin('lesson')}>
              Write a lesson
            </ButtonBase>
            {run && (
              <ButtonBase sx={chatLayout.row} onClick={() => begin('course')}>
                Build a course
              </ButtonBase>
            )}
            {starters.map((text) => (
              <ButtonBase
                key={text}
                sx={chatLayout.row}
                onClick={() => start(text)}
              >
                {text}
              </ButtonBase>
            ))}
            <Box component="p" sx={chatLayout.limits}>
              {limit}
            </Box>
          </Box>
        )}
        {turns.map((turn) => (
          <ChatTurn
            key={turn.id}
            turn={last === turn && activity ? { ...turn, activity } : turn}
            openSlide={slide}
            onShow={onShowEdit}
            {...(turn === last && {
              onAskAgain: canAsk ? () => start(askAgainText) : undefined,
              onTryAgain:
                canAsk &&
                !lesson?.draft &&
                (!run?.stage || run.stage === 'plan' || run.settled) &&
                turn.state === 'failed'
                  ? tryAgain
                  : undefined,
              onNewChat: restart,
              other: other && {
                name: other.name,
                onAsk: () => askOther(other.id),
              },
            })}
          />
        ))}
        {lesson?.problem && (
          <Box role="alert" sx={chatLayout.notice}>
            {lesson.problem}
          </Box>
        )}
        {run?.stage && (
          <CourseChat
            run={run}
            conversation={conversation}
            busy={!!lesson?.busy}
            working={isWorking}
            showApplied={onShowApplied}
            onShow={(i, l) => onShowLesson?.(i, l)}
            onSettings={() => onLabSettings?.()}
          />
        )}
        {lesson && !run?.stage && (lesson.draft || lesson.applied) && (
          <LessonNotices
            plan={lesson.draft ? lesson.plan : undefined}
            reviews={lesson.draft ? lesson.reviews : lesson.previous?.reviews}
            kept={lesson.draft ? lesson.kept : (lesson.previous?.kept ?? [])}
            omitted={lesson.omitted}
            applied={lesson.draft ? undefined : lesson.applied}
            show={(index) => onShowLesson?.(index)}
            showApplied={onShowApplied}
          />
        )}
        {(lesson?.applied || lesson?.declined) && !plan && !run?.stage && (
          <Box data-settled sx={chatLayout.suggestion}>
            <span>
              {lesson.applied?.auName ?? lesson.previous?.draft.outline.title}
            </span>
            <span>{lesson.declined ? 'Declined' : 'Applied'}</span>
            <Button
              size="small"
              disabled={lesson.busy || isWorking}
              onClick={lesson.undo}
            >
              Undo
            </Button>
          </Box>
        )}
        {lesson?.draft && plan && (
          <>
            <ChatDetails
              text={'Plan, ' + plan.slides.length + ' slides'}
              steps={plan.slides.map((s) => s.title)}
            >
              <TextField
                label="Lesson title"
                size="small"
                disabled={lesson.busy}
                value={plan.title}
                onChange={(event) =>
                  lesson.setPlan({ ...plan, title: event.target.value })
                }
              />
            </ChatDetails>
            {!isWorking && next >= 0 && (
              <Box sx={chatLayout.notice}>
                <span>
                  {count} of {plan.slides.length} slides are finished.
                </span>
                <Button
                  size="small"
                  variant="outlined"
                  disabled={!canAsk}
                  onClick={() => continueLesson()}
                >
                  Continue
                </Button>
                {!count && (
                  <Button size="small" onClick={lesson.decline}>
                    Decline
                  </Button>
                )}
              </Box>
            )}
            {!isWorking &&
              lesson.draft.slides.map(({ problems }, i) =>
                problems.length ? (
                  <Box key={i} sx={chatLayout.notice}>
                    <span>
                      Slide {i + 1}, {plan.slides[i].title}.{' '}
                      {problems.join(' ')}
                      {(lesson.reviews[i]?.failures ?? 0) >= 3 &&
                        ' I tried to fix it twice.'}
                    </span>
                    <Button
                      size="small"
                      disabled={!canAsk}
                      onClick={() => continueLesson(i)}
                    >
                      Try again
                    </Button>
                    {plan.slides[i].practice === 'quiz' && (
                      <Button
                        size="small"
                        disabled={!canAsk}
                        onClick={() => continueLesson(i, true)}
                      >
                        Leave the question out
                      </Button>
                    )}
                  </Box>
                ) : null,
              )}
            {isWorking && (
              <Box sx={chatLayout.hint}>
                You can read finished slides while I write.
              </Box>
            )}
            {count > 0 && (
              <Box sx={chatLayout.suggestion}>
                <span>
                  {plan.title}
                  {isWorking
                    ? ', ' + count + (count === 1 ? ' slide' : ' slides')
                    : ''}
                </span>
                {!isWorking && (
                  <Button
                    size="small"
                    disabled={lesson.busy}
                    onClick={lesson.decline}
                  >
                    Decline
                  </Button>
                )}
                <Button size="small" onClick={() => onShowLesson?.()}>
                  Show
                </Button>
              </Box>
            )}
          </>
        )}
        {labSearch !== undefined && lesson && (
          <LessonLabs
            words={labSearch}
            onChoose={chooseLab}
            onSettings={() => onLabSettings?.()}
            onResults={(items) => {
              lesson.labs.current = items;
            }}
          />
        )}
        {step === 'brief' && (
          <ButtonBase
            sx={chatLayout.row}
            onClick={() => start('Go on without it', true)}
          >
            Go on without it
          </ButtonBase>
        )}
        {lesson?.draft?.isLabMissing &&
          !isWorking &&
          lesson.kept.includes(labIndex) && (
            <Box sx={chatLayout.hint}>
              Slide {labIndex + 1} has a place for a lab. Choose the lab in the
              editor after Apply.
            </Box>
          )}
        {lesson?.draft &&
          !isWorking &&
          lesson.kept.includes(labIndex) &&
          !lesson.brief && (
            <Box sx={chatLayout.answer}>
              Slide {labIndex + 1} has no steps for the lab, because I don’t
              know what learners do in it.{' '}
              <ButtonBase onClick={addSteps}>Add the steps</ButtonBase>
            </Box>
          )}
        {step === 'length' &&
          ['About 20 minutes', 'About 40 minutes', 'You decide'].map(
            (choice) => (
              <ButtonBase
                key={choice}
                sx={chatLayout.row}
                onClick={() => start(choice)}
              >
                {choice}
              </ButtonBase>
            ),
          )}
        {lesson &&
          plan &&
          !lesson.draft &&
          canAsk &&
          labIndex >= 0 &&
          !step && (
            <ButtonBase sx={chatLayout.row} onClick={findLab}>
              Lab · {labName ?? 'Choose a lab'}
            </ButtonBase>
          )}
        {lesson && plan && !lesson.draft && canAsk && !step && (
          <LessonPlan plan={plan} onEdit={lesson.setPlan} onWrite={write} />
        )}
      </Box>
      <Box role="status" sx={visuallyHidden}>
        {announcement}
      </Box>
      {!isMissing && (
        <MessageBox
          ref={box}
          value={draft}
          onChange={setDraft}
          canSend={Boolean(canAsk)}
          onSend={() => start(draft)}
          onStop={() => {
            stop();
            box.current?.focus();
          }}
          isWorking={isWorking}
          placeholder={
            run?.changing
              ? 'What should change on slide ' + (run.changing.slide + 1) + '?'
              : changing !== undefined
                ? 'What should change on slide ' + (changing + 1) + '?'
                : step === 'brief'
                  ? 'Type or paste what learners do'
                  : step === 'length' || step === 'search'
                    ? 'Or type your answer'
                    : plan && !lesson?.draft
                      ? 'Or say what should change'
                      : undefined
          }
          context={
            (step || plan || run?.stage || courseStart) && course
              ? course
              : !slide
                ? 'This course'
                : hasSelection
                  ? 'Selected text'
                  : 'This slide'
          }
          assistants={installed ?? []}
          assistant={assistant}
          onLook={look}
          onChoose={(id) => {
            if (id === assistant?.id) return;
            choose(id);
            if (last) restart();
          }}
          menuNote={[last && 'Another assistant starts a new chat.', limit]
            .filter(Boolean)
            .join(' ')}
        />
      )}
    </Box>
  );
}
