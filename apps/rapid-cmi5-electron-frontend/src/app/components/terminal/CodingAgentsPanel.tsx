import { useCallback, useEffect, useRef, useState } from 'react';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import { PanelRightCloseIcon, PackageXIcon } from 'lucide-react';
import { SparkleIcon, type SuggestedEdit } from '@rapid-cmi5/react-editor';
import { ModalDialog } from '@rapid-cmi5/ui';
import { SuggestedEditCard } from './SuggestedEditCard';
import {
  StatusDot,
  TabButton,
  TerminalView,
  hideButtonStyle,
  stripButtonStyle,
  type SessionStatus,
} from './TerminalView';
import { isAlive, useKeptSession } from './useKeptSession';

const titleStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  margin: 0,
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  whiteSpace: 'nowrap',
} as const;

interface NotInstalledOverlayProps {
  name: string;
  installCommand: string;
}

function NotInstalledOverlay({
  name,
  installCommand,
}: NotInstalledOverlayProps) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: '#1e1e1e',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        padding: 32,
        zIndex: 10,
      }}
    >
      <PackageXIcon size={36} color="#f48771" strokeWidth={1.5} />
      <div style={{ color: '#e0e0e0', fontSize: 14, fontWeight: 600 }}>
        {name} is not installed on this computer
      </div>
      <div
        style={{
          color: '#888',
          fontSize: 12,
          textAlign: 'center',
          maxWidth: 340,
          lineHeight: 1.6,
        }}
      >
        Run this in a terminal, then press Try again:
      </div>
      <div
        style={{
          background: '#252526',
          border: '1px solid #3c3c3c',
          borderRadius: 4,
          padding: '7px 14px',
          fontFamily: 'Menlo, Monaco, "Courier New", monospace',
          fontSize: 12,
          color: '#9cdcfe',
          userSelect: 'all',
        }}
      >
        {installCommand}
      </div>
    </div>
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
    <div
      style={{
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        background: '#1e1e1e',
        borderLeft: '1px solid #333',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          background: '#252526',
          color: '#cccccc',
          borderBottom: '1px solid #333',
          display: 'flex',
          alignItems: 'stretch',
          justifyContent: 'space-between',
          flex: '0 0 auto',
          minHeight: 30,
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0 6px',
            paddingLeft: 8,
            minWidth: 0,
          }}
        >
          <h2 style={titleStyle}>
            <SparkleIcon size={14} />
            AI Tools
          </h2>
          {assistants.length > 1 ? (
            assistants.map((assistant) => (
              <TabButton
                key={assistant}
                active={mode === assistant}
                onClick={() => setMode(assistant)}
                label={labels[assistant]}
                status={sessions[assistant].session?.status ?? 'starting'}
              />
            ))
          ) : (
            <h3
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                margin: 0,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {labels[mode]}
              <StatusDot status={session?.status ?? 'starting'} />
            </h3>
          )}
          <span role="status" className="visually-hidden">
            {session && `${labels[mode]} ${statusTexts[session.status]}.`}
          </span>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            marginLeft: 'auto',
            minWidth: 0,
            paddingRight: 6,
          }}
        >
          {isAlive(session) && (
            <Button
              size="small"
              onClick={() => setQuestion('end')}
              sx={stripButtonStyle}
            >
              End
            </Button>
          )}
          {session && !isAlive(session) && (
            <Button size="small" onClick={restart} sx={stripButtonStyle}>
              {session.status === 'exited' ? 'Start again' : 'Try again'}
            </Button>
          )}
          <Tooltip title="Hide" placement="top">
            <IconButton size="small" onClick={onClose} sx={hideButtonStyle}>
              <PanelRightCloseIcon
                size={20}
                strokeWidth={1.75}
                absoluteStrokeWidth={true}
              />
            </IconButton>
          </Tooltip>
        </div>
      </div>

      <SuggestedEditCard edit={suggestedEdit} />

      <div style={{ flex: '1 0 120px', minHeight: 120, position: 'relative' }}>
        {assistants.map((assistant) => {
          const { session, restart, report } = sessions[assistant];
          return (
            session && (
              <div
                key={assistant}
                style={{
                  position: 'absolute',
                  inset: 0,
                  padding: 4,
                  display: mode === assistant ? 'block' : 'none',
                }}
              >
                <TerminalView
                  key={session.run}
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
      </div>

      <ModalDialog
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
    </div>
  );
}
