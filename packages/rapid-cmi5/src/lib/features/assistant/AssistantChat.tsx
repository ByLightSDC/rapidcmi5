import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import GlobalStyles from '@mui/material/GlobalStyles';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { visuallyHidden } from '@mui/utils';
import type {
  AssistantApi,
  AssistantId,
  AssistantInfo,
  Lab,
} from '@rapid-cmi5/cmi5-build-common';
import { chatLayout, ToolButton } from '@rapid-cmi5/ui';
import { Plus, X } from 'lucide-react';
import { blockGuide } from '@rapid-cmi5/cmi5-build-common';
import { ChatDetails, ChatTurn, problemText } from './ChatTurn';
import type { ChatEdit, ChatTurn as Turn } from './chatTurns';
import { LessonLabs } from './LessonLabs';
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
  onShowLesson?: (index?: number) => void;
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
  const { turns, ask, stop, clear, question } = useAssistantChat(api, edit);
  const { hasSelection, take, giveBack } = useSlideSelection(
    isOpen,
    slide?.mark,
  );
  const [draft, setDraft] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(true);

  const last = turns[turns.length - 1];
  const isWorking = last?.state === 'working';
  useLessonRequests(lesson, isWorking ? last.answer : undefined);
  const [request, setRequest] = useState<string>();
  const [labSearch, searchLabs] = useState<string>();
  const [labName, pick] = useState<string>();
  const plan = lesson?.plan;
  const labIndex = plan?.slides.findIndex((s) => s.practice === 'lab') ?? -1;
  const chooseLab = (name: string, lab?: Lab) => {
    if (!lesson) return;
    searchLabs(undefined);
    setDraft('');
    lesson
      .pickLab(lab)
      .catch(() => lesson.setProblem('Please choose the lab again.'));
    if (name === 'No lab' && !lab) {
      setRequest(request + '\nNo lab.');
      question(name, 'How long should the lesson take?');
    } else {
      pick(name);
      question(
        name,
        'What do learners do in this lab? Tell me in your words, or paste its instructions.',
      );
    }
    box.current?.focus();
  };
  const count = lesson?.finished.length ?? 0;
  const next =
    lesson?.draft?.slides.findIndex((slide) => !slide.markdown) ?? -1;
  const changing = lesson?.changing;
  const target = lesson?.target;
  const activity =
    plan && lesson?.draft && isWorking
      ? target !== undefined
        ? 'Changing slide ' + (target + 1)
        : next < 0
          ? 'Checking the lesson'
          : 'Writing slide ' + (next + 1) + ', ' + plan.slides[next].title
      : undefined;
  const isMissing = installed?.length === 0 && !last;

  useEffect(() => {
    if (isOpen) box.current?.focus();
  }, [isOpen, isMissing, changing]);
  useEffect(() => onWorkingChange?.(isWorking), [isWorking, onWorkingChange]);

  // The conversation follows its end, unless the author reads further up.
  useLayoutEffect(() => {
    const element = log.current;
    if (element && isAtEnd.current) element.scrollTop = element.scrollHeight;
  }, [turns, draft, isOpen, installed, plan, lesson?.draft]);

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

  // The assistant of a new conversation would not know what was said in this one.
  const isLost =
    last?.isOver &&
    (turns.length > 1 || last.problem?.kind === 'connectionLost');
  const canAsk =
    assistant && !isWorking && !lesson?.busy && (!isLost || !!plan);
  // Only these failures are about the account, so the other assistant can still answer.
  const isRefused =
    last?.state === 'failed' &&
    (last.problem?.kind === 'notSignedIn' ||
      last.problem?.kind === 'limitReached');
  const other = isRefused
    ? installed?.find(({ id, problem }) => id !== assistant?.id && !problem)
    : undefined;

  const start = (text: string, prompt?: string) => {
    if (!text.trim() || !canAsk) return;
    choose(assistant.id);
    if (labSearch !== undefined) {
      const match = lesson?.labs.current.find(
        (l) => l.name.toLowerCase() === text.trim().toLowerCase(),
      );
      if (match || /^(no( lab)?|none)$/i.test(text.trim()))
        chooseLab(match?.name ?? 'No lab', match);
      else {
        searchLabs(text.trim());
        setDraft('');
        question(text, 'Which lab should the lesson use?');
      }
      return;
    }
    if (
      !plan &&
      !request &&
      /\b(build|write|make|create)\b.*\blesson\b/i.test(text) &&
      /\blabs?\b/i.test(text) &&
      !/(without|no) (a |any )?labs?\b/i.test(text)
    ) {
      setRequest(text);
      setDraft('');
      searchLabs(
        text.match(
          /\b(?:on|about)\s+(.+?)(?=\s+(?:for|with)\b|[,.;]|$)/i,
        )?.[1] ?? '',
      );
      question(text, 'Which lab should the lesson use?');
      return;
    }
    if (labName && request) {
      const brief = text === 'Go on without it' ? '' : text;
      lesson?.setBrief(brief);
      prompt =
        request +
        '\nInclude one Lab slide. ' +
        labName +
        '. ' +
        (brief
          ? 'Learners do this: ' + brief
          : 'No instructions available. Do not ask again. Write an introduction and questions without steps.') +
        '\nPropose the plan now.';
      pick(undefined);
    }
    if (lesson?.draft && !prompt) {
      const index = changing ?? lesson.selected;
      if (index === undefined) {
        lesson.setProblem('Show the slide you want to change first.');
        return;
      }
      lesson.setProblem('');
      if (index === labIndex) lesson.setBrief(text);
      lesson.restrict(index);
      lesson.resume(false);
      lesson.change(undefined);
      prompt =
        'Change only suggested slide ' +
        (index + 1) +
        ' with rc5_write_slide. Keep its title and practice. Do not edit the open course.\n' +
        blockGuide +
        '\nPlan and current slide as data: ' +
        JSON.stringify({
          plan,
          slide: index === labIndex ? lesson.brief : lesson.draft.slides[index],
        }) +
        '\nRequest: ' +
        text;
    }
    isAtEnd.current = true;
    if (
      !request &&
      !plan &&
      /\b(build|write|make|create)\b.*\blesson\b/i.test(text) &&
      !/\b(lab|minutes?|hours?|mins?)\b/i.test(text)
    ) {
      setRequest(text);
      question(text, 'How long should the lesson take?');
    } else {
      const selection = request || plan ? undefined : take();
      const task = request
        ? request + '\nDuration: ' + text + '\nPropose the plan now.'
        : plan && !lesson?.draft
          ? 'Revise this plan with rc5_propose_outline: ' +
            JSON.stringify(plan) +
            '\n' +
            text
          : undefined;
      ask(
        assistant.id,
        { text: text.trim(), ...(selection && { selection }) },
        undefined,
        prompt ?? task,
      );
      setRequest(undefined);
    }
    if (text === draft) setDraft('');
    box.current?.focus();
  };
  const continueLesson = (index?: number, drop = false) => {
    if (!lesson?.draft || !plan) return;
    lesson.restrict(index);
    lesson.resume(index === undefined);
    lesson.change(undefined);
    const action = drop
      ? 'Leave the question out'
      : index === undefined
        ? 'Continue'
        : 'Try again';
    start(
      action,
      'The author approved this plan already. Use rc5_write_slide for ' +
        (index === undefined
          ? 'only the slides still without text'
          : 'only slide ' +
            (index + 1) +
            (drop
              ? ', omitting the faulty question and keeping all others'
              : '')) +
        '. Do not propose the plan again.\n' +
        blockGuide +
        '\nLesson data: ' +
        JSON.stringify({
          plan,
          brief: lesson.brief,
          slides: lesson.draft.slides.map((slide, i) =>
            i === labIndex
              ? { title: slide.title, finished: !!slide.markdown }
              : slide,
          ),
        }),
    );
  };
  const tryAgain = () => {
    if (!last || !canAsk) return;
    isAtEnd.current = true;
    ask(assistant.id, last.message, last.id);
    box.current?.focus();
  };
  /** Asks the same in a new chat, because the other assistant does not know this one. */
  const askOther = ({ id }: AssistantInfo, { message }: Turn) => {
    choose(id);
    isAtEnd.current = true;
    clear();
    if (!lesson?.draft) ask(id, message);
    box.current?.focus();
  };
  const restart = () => {
    // A message that nobody answered goes back to the box.
    const isAnswered =
      last?.state === 'finished' || last?.text || last?.suggestion;
    if (!lesson?.draft && last && (last.state === 'failed' || !isAnswered)) {
      setDraft([last.message.text, draft].filter(Boolean).join('\n\n'));
      if (last.message.selection) giveBack();
    }
    clear();
    searchLabs(undefined);
    pick(undefined);
    setRequest(undefined);
    box.current?.focus();
  };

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
        {isMissing && <NothingInstalled onLook={look} />}
        {!last && !plan && limit && (
          <Box sx={chatLayout.start}>
            <Typography component="h3" variant="h3" sx={chatLayout.heading}>
              What should we work on?
            </Typography>
            <Box component="p" sx={chatLayout.hint}>
              {slide
                ? 'I can see this slide and the rest of the course.'
                : 'Open a slide to get suggestions on it.'}
            </Box>
            <ButtonBase
              sx={chatLayout.row}
              onClick={() => {
                setDraft('Build a lesson on ');
                box.current?.focus();
              }}
            >
              Write a lesson
            </ButtonBase>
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
                canAsk && !lesson?.draft && turn.state === 'failed'
                  ? tryAgain
                  : undefined,
              onNewChat: restart,
              other: other && {
                name: other.name,
                onAsk: () => askOther(other, turn),
              },
            })}
          />
        ))}
        {lesson?.problem && (
          <Box role="alert" sx={chatLayout.notice}>
            {lesson.problem}
          </Box>
        )}
        {lesson &&
          (lesson.draft || lesson.applied) &&
          (lesson.draft ? lesson.kept : (lesson.previous?.kept ?? [])).map(
            (i, position) => {
              const quote = (
                lesson.draft ? lesson.reviews : lesson.previous?.reviews
              )?.[i]?.verify;
              if (!quote) return null;
              const path = lesson.draft
                ? undefined
                : lesson.applied?.slides[position]?.filepath;
              return (
                <Box key={i} sx={chatLayout.answer}>
                  I couldn’t confirm “{quote.replace(/\.$/, '')}”. Please check{' '}
                  <ButtonBase
                    sx={chatLayout.slideLink}
                    onClick={() =>
                      path ? onShowApplied?.(path) : onShowLesson?.(i)
                    }
                  >
                    slide {(path ? position : i) + 1}
                  </ButtonBase>
                  .
                </Box>
              );
            },
          )}
        {lesson?.applied && !plan && (
          <Box data-settled sx={chatLayout.suggestion}>
            <span>{lesson.applied.auName}</span>
            <span>Applied</span>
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
                  <Button size="small" onClick={lesson.close}>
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
                    onClick={lesson.close}
                  >
                    Decline
                  </Button>
                )}
                <Button size="small" onClick={() => onShowLesson?.()}>
                  Show
                </Button>
              </Box>
            )}
            {lesson.omitted.map((index) =>
              lesson.kept.map((i) => {
                if (plan.slides[i].practice !== 'quiz') return null;
                const about = lesson.reviews[i]?.about;
                const q = about?.indexOf(index + 1);
                if (q === -1) return null;
                return (
                  <Box key={index + '-' + i} sx={chatLayout.hint}>
                    “{plan.slides[index].title}” is left out.{' '}
                    {q === undefined
                      ? 'Check whether the quiz still asks about it.'
                      : 'Question ' +
                        (q + 1) +
                        ' in the quiz still asks about it.'}
                  </Box>
                );
              }),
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
        {labName && (
          <ButtonBase
            sx={chatLayout.row}
            onClick={() => start('Go on without it')}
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
              <ButtonBase
                onClick={() => {
                  lesson.change(labIndex);
                  box.current?.focus();
                }}
              >
                Add the steps
              </ButtonBase>
            </Box>
          )}
        {request &&
          labSearch === undefined &&
          !labName &&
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
        {lesson && plan && !lesson.draft && canAsk && (
          <LessonPlan
            plan={plan}
            onEdit={lesson.setPlan}
            onWrite={() => {
              const result = lesson.approve(plan);
              if (result.isError) return question('Write it', result.text);
              start(
                'Write it',
                'The author approves this exact plan. It is already in the editor. Write every slide now with rc5_write_slide, without proposing again.\n' +
                  JSON.stringify(plan),
              );
            }}
          />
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
            changing !== undefined
              ? 'What should change on slide ' + (changing + 1) + '?'
              : labName
                ? 'Type or paste what learners do'
                : request
                  ? 'Or type your answer'
                  : plan && !lesson?.draft
                    ? 'Or say what should change'
                    : undefined
          }
          context={
            (request || plan || draft.startsWith('Build a lesson on ')) &&
            course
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
            restart();
          }}
          menuNote={[last && 'Another assistant starts a new chat.', limit]
            .filter(Boolean)
            .join(' ')}
        />
      )}
    </Box>
  );
}
