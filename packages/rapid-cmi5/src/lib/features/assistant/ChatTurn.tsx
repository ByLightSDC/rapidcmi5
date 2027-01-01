import { useId, useState, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import type { AssistantProblem } from '@rapid-cmi5/cmi5-build-common';
import { chatLayout, ToolButton, useToaster } from '@rapid-cmi5/ui';
import { ChevronRight, Copy } from 'lucide-react';
import { AnswerText } from './AnswerText';
import type { ChatSuggestion, ChatTurn as Turn } from './chatTurns';

const minute = 60;

function timeText(milliseconds: number) {
  const seconds = Math.max(1, Math.round(milliseconds / 1000));
  if (seconds < minute) return `${seconds}s`;
  return `${Math.floor(seconds / minute)}m ${seconds % minute}s`;
}

/** Says when a limit ends, with the day unless it is today. */
function untilText(until: string | undefined) {
  const time = new Date(until ?? '');
  if (Number.isNaN(time.getTime())) return '';
  const clock = time.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (time.toDateString() === new Date().toDateString())
    return ` It is free again at ${clock}.`;
  const day = time.toLocaleDateString([], { month: 'long', day: 'numeric' });
  return ` It is free again on ${day} at ${clock}.`;
}

export const problemText = ({ message, until }: AssistantProblem) =>
  message + untilText(until);

function Copying({ text }: { text: string }) {
  const notify = useToaster();
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => notify({ message: 'Copied', severity: 'success' }),
      () =>
        notify({ message: 'The answer was not copied.', severity: 'error' }),
    );
  return (
    <Box data-copy="" sx={chatLayout.copy}>
      <ToolButton
        compact
        Icon={Copy}
        label="Copy"
        tooltipPlacement="top"
        onClick={copy}
      />
    </Box>
  );
}

export function ChatDetails({
  text,
  steps,
  children,
}: {
  children?: ReactNode;
  text: string;
  steps: string[];
}) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);

  if (!steps.length) return <Box sx={chatLayout.activity}>{text}</Box>;
  return (
    <>
      <ButtonBase
        sx={chatLayout.activity}
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => setIsOpen(!isOpen)}
      >
        {text}
        <ChevronRight size={chatLayout.chevron} aria-hidden="true" />
      </ButtonBase>
      {isOpen && children}
      <Box component="ul" id={id} hidden={!isOpen} sx={chatLayout.steps}>
        {steps.map((step, index) => (
          <li key={index}>{step}</li>
        ))}
      </Box>
    </>
  );
}

interface NoticeAction {
  label: string;
  /** It is missing when this cannot be done any more. */
  onClick?: () => void;
}

/** What went wrong and what to do about it. */
function Notice({ text, actions }: { text: string; actions: NoticeAction[] }) {
  const possible = actions.filter(({ onClick }) => onClick);
  return (
    <Box sx={chatLayout.notice}>
      <span>{text}</span>
      {possible.length > 0 && (
        <Box sx={chatLayout.choices}>
          {possible.map(({ label, onClick }) => (
            <Button
              key={label}
              size="small"
              variant="outlined"
              onClick={onClick}
            >
              {label}
            </Button>
          ))}
        </Box>
      )}
    </Box>
  );
}

const settledTexts = {
  applied: 'Applied',
  declined: 'Declined',
  replaced: 'Replaced',
};

function Suggestion({
  suggestion: { slide, slideKey, state },
  openSlide,
  onShow,
  onAskAgain,
}: {
  suggestion: ChatSuggestion;
  openSlide: ChatTurnProps['openSlide'];
  onShow: () => void;
  onAskAgain?: () => void;
}) {
  const isHere = slideKey !== undefined && slideKey === openSlide?.key;
  if (state === 'stale')
    return (
      <Notice
        text={`${isHere ? 'This slide' : `“${slide}”`} changed after that, so the suggestion no longer fits.`}
        actions={[
          { label: 'Suggest again', onClick: isHere ? onAskAgain : undefined },
        ]}
      />
    );
  const text = `Suggested change on ${isHere ? 'this slide' : `“${slide}”`}`;
  if (state !== 'waiting')
    return (
      <Box sx={chatLayout.suggestion} data-settled="">
        <span>{text}</span>
        <span>{settledTexts[state]}</span>
      </Box>
    );
  return (
    <ButtonBase sx={chatLayout.suggestion} onClick={onShow}>
      <span>{text}</span>
      <span>Show</span>
    </ButtonBase>
  );
}

export interface ChatTurnProps {
  turn: Turn;
  /** The slide that is open. */
  openSlide: { key: string } | undefined;
  onShow: () => void;
  onAskAgain?: () => void;
  onTryAgain?: () => void;
  onNewChat?: () => void;
  /** Another assistant that can answer the message instead. */
  other?: { name: string; onAsk: () => void };
}

/** A message of the author and the answer to it. */
export function ChatTurn({
  turn,
  openSlide,
  onShow,
  onAskAgain,
  onTryAgain,
  onNewChat,
  other,
}: ChatTurnProps) {
  const { message, state, activity, text, worked, problem } = turn;
  const isWorking = state === 'working';
  const live = isWorking && activity !== undefined && (
    <Box sx={chatLayout.activity}>
      <Box component="span" sx={chatLayout.working}>
        {activity}
      </Box>
    </Box>
  );
  return (
    <Box sx={chatLayout.turn}>
      {message.text && <Box sx={chatLayout.message}>{message.text}</Box>}
      {worked !== undefined && (
        <ChatDetails
          text={`Worked for ${timeText(worked)}`}
          steps={turn.steps}
        />
      )}
      {text && (
        <Box data-answer="" sx={chatLayout.answer}>
          <AnswerText text={text} isArriving={isWorking} />
          {!isWorking && <Copying text={text} />}
        </Box>
      )}
      {live}
      {state === 'stopped' && <Box sx={chatLayout.activity}>Stopped</Box>}
      {turn.suggestion && !isWorking && (
        <Suggestion
          suggestion={turn.suggestion}
          openSlide={openSlide}
          onShow={onShow}
          onAskAgain={onAskAgain}
        />
      )}
      {problem && (
        <Notice
          text={problemText(problem)}
          actions={[
            onTryAgain
              ? { label: 'Try again', onClick: onTryAgain }
              : { label: 'New chat', onClick: onNewChat },
            ...(other
              ? [{ label: `Use ${other.name}`, onClick: other.onAsk }]
              : []),
          ]}
        />
      )}
    </Box>
  );
}
