import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, Paper, Typography, useTheme } from '@mui/material';
import { X } from 'lucide-react';
import { SparkleIcon, type SuggestedEdit } from '@rapid-cmi5/react-editor';
import {
  ModalDialog,
  aiPanelLayout,
  controlSizes,
  ToolButton,
} from '@rapid-cmi5/ui';
import { SuggestedEditCard } from './SuggestedEditCard';
import { StatusDot, TerminalView, type SessionStatus } from './TerminalView';
import { isAlive, useKeptSession } from './useKeptSession';

interface NotInstalledOverlayProps {
  name: string;
  installCommand: string;
}

function NotInstalledOverlay({
  name,
  installCommand,
}: NotInstalledOverlayProps) {
  return (
    <Paper
      square
      elevation={0}
      role="alert"
      sx={{
        position: 'absolute',
        inset: 0,
        overflow: 'auto',
        py: 2,
        overflowWrap: 'anywhere',
      }}
    >
      <Typography variant="subtitle2">
        {name} is not installed on this computer.
      </Typography>
      <details>
        <summary>Installation instructions</summary>
        <Typography variant="body2">
          Run this command in a terminal, then choose Try again.
        </Typography>
        <Box component="code" sx={{ userSelect: 'all' }}>
          {installCommand}
        </Box>
      </details>
    </Paper>
  );
}

type AgentMode = 'claude' | 'codex';

/** The assistants that the panel offers. The first one opens when none was used before. */
const offeredAssistants: readonly AgentMode[] = ['codex'];

const labels: Record<AgentMode, string> = { claude: 'Claude', codex: 'Codex' };
const installCommands: Record<AgentMode, string> = {
  claude: 'npm install -g @anthropic-ai/claude-code',
  codex: 'npm install -g @openai/codex',
};
const statusTexts: Record<SessionStatus, string> = {
  starting: 'is starting',
  running: 'is running',
  exited: 'has ended',
  error: 'did not start',
  missing: 'is not installed on this computer',
};

/** An assistant counts as working for this long after each output. */
const WORKING_MS = 2000;

const STORAGE_KEY_MODE = 'codingAgents.mode';

/** The assistant that was used last, when the panel still offers it. */
function readStoredMode(assistants: readonly AgentMode[]): AgentMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY_MODE);
    return assistants.find((mode) => mode === stored) ?? assistants[0];
  } catch {
    return assistants[0];
  }
}

interface CodingAgentsPanelProps {
  open: boolean;
  onClose: () => void;
  /** Tells whether the assistant works, also while the panel is hidden. */
  onThinkingChange?: (thinking: boolean) => void;
  assistants?: readonly AgentMode[];
  suggestedEdit?: SuggestedEdit | null;
}

export default function CodingAgentsPanel(props: CodingAgentsPanelProps) {
  if (typeof window === 'undefined') return null;
  if (!window.claudeApi && !window.codexApi) return null;
  return <CodingAgentsPanelInner {...props} />;
}

/** Tells whether the program printed something in the last moments. */
function useWorking(onThinkingChange?: (thinking: boolean) => void) {
  const [isWorking, setIsWorking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const noteOutput = useCallback(() => {
    setIsWorking(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setIsWorking(false), WORKING_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    onThinkingChange?.(isWorking);
  }, [isWorking, onThinkingChange]);
  return noteOutput;
}

function CodingAgentsPanelInner({
  open,
  onClose,
  onThinkingChange,
  assistants = offeredAssistants,
  suggestedEdit = null,
}: CodingAgentsPanelProps) {
  const theme = useTheme();
  const [mode, setMode] = useState<AgentMode>(() => readStoredMode(assistants));
  const sessions = {
    claude: useKeptSession(open && mode === 'claude'),
    codex: useKeptSession(open && mode === 'codex'),
  };
  const { session, restart, end } = sessions[mode];
  const noteOutput = useWorking(onThinkingChange);

  // The author is asked before a session that still runs is ended.
  const [question, setQuestion] = useState<'end' | 'restart' | null>(null);
  const isAsking = question !== null && isAlive(session);
  const isEnding = useRef(false);
  const answer = (isConfirmed: boolean) => {
    if (isConfirmed && question === 'restart') restart();
    isEnding.current = isConfirmed && question === 'end';
    setQuestion(null);
  };
  useEffect(() => {
    if (!isAlive(session)) setQuestion(null);
  }, [session]);
  // The panel is hidden first, while its button can still give focus back.
  useEffect(() => {
    if (open || !isEnding.current) return;
    isEnding.current = false;
    end();
  }, [open, end]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_MODE, mode);
    } catch {
      // storage unavailable
    }
  }, [mode]);

  return (
    <Paper
      square
      elevation={0}
      sx={{
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'auto',
        ...aiPanelLayout.panel,
      }}
    >
      <Box sx={aiPanelLayout.top}>
        <Box sx={aiPanelLayout.header}>
          <Typography component="h2" sx={aiPanelLayout.caption}>
            <SparkleIcon size={controlSizes.headerIcon} />
            AI Tools
          </Typography>
          <ToolButton
            compact
            Icon={X}
            label="Hide AI Tools"
            onClick={onClose}
          />
        </Box>
        <Box sx={aiPanelLayout.actions}>
          {assistants.length > 1 ? (
            assistants.map((assistant) => (
              <Button
                key={assistant}
                size="small"
                aria-pressed={mode === assistant}
                onClick={() => setMode(assistant)}
                endIcon={
                  <StatusDot
                    status={sessions[assistant].session?.status ?? 'starting'}
                  />
                }
              >
                {labels[assistant]}
              </Button>
            ))
          ) : (
            <Typography component="h3" sx={aiPanelLayout.heading}>
              {labels[mode]}
              <StatusDot status={session?.status ?? 'starting'} />
            </Typography>
          )}
          <span role="status" className="visually-hidden">
            {session && `${labels[mode]} ${statusTexts[session.status]}.`}
          </span>
          {isAlive(session) && (
            <Button
              sx={{ ml: 'auto' }}
              size="small"
              onClick={() => setQuestion('end')}
            >
              End
            </Button>
          )}
          {session && !isAlive(session) && (
            <Button sx={{ ml: 'auto' }} size="small" onClick={restart}>
              {session.status === 'exited' ? 'Start again' : 'Try again'}
            </Button>
          )}
        </Box>
      </Box>
      <SuggestedEditCard edit={suggestedEdit} />
      <Box sx={aiPanelLayout.output}>
        {assistants.map((assistant) => {
          const { session, restart, report } = sessions[assistant];
          return (
            session && (
              <div
                key={assistant}
                style={{
                  position: 'absolute',
                  inset: 0,
                  paddingInline: 'var(--rc-row)',
                  paddingBlock: aiPanelLayout.outputInset,
                  display: mode === assistant ? 'block' : 'none',
                }}
              >
                <TerminalView
                  key={session.run}
                  colours={aiPanelLayout.colours[theme.palette.mode]}
                  api={
                    assistant === 'claude' ? window.claudeApi : window.codexApi
                  }
                  visible={open && mode === assistant}
                  onStatusChange={report}
                  missingBinaryName={assistant}
                  onOutput={noteOutput}
                  onTryAgain={() =>
                    isAlive(session) ? setQuestion('restart') : restart()
                  }
                />
              </div>
            )
          );
        })}
        {session?.status === 'missing' && (
          <NotInstalledOverlay
            name={labels[mode]}
            installCommand={installCommands[mode]}
          />
        )}
      </Box>

      <ModalDialog
        compact
        title={`End the ${labels[mode]} session?`}
        message="Your slides stay as they are."
        buttons={['Cancel', 'End session']}
        handleAction={(button) => answer(button === 1)}
        dialogProps={{
          open: isAsking,
          onClose: () => answer(false),
          // The panel lies above the layer of the other dialogs.
          sx: { zIndex: 'tooltip' },
          TransitionProps: {
            onExited: () => {
              if (isEnding.current) onClose();
            },
          },
        }}
      />
    </Paper>
  );
}
