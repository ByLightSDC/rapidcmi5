import { learnerLayout } from '@rapid-cmi5/ui';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { LabFrame, type LabFrameHandle, type LabFrameProps } from './LabFrame';
import type { LabConnection, LabMachine, LabRect } from './labTypes';

export const machine = (
  id: string,
  name: string,
  connection: LabConnection = { kind: 'connected' },
): LabMachine => ({
  id,
  name,
  kind: 'machine',
  protocol: 'RDP',
  connection,
});

export const service: LabMachine = {
  id: 'service',
  name: 'Web service',
  kind: 'container',
  protocol: 'SSH',
  connection: { kind: 'connected' },
};

const tasks = {
  done: 2,
  total: 5,
  list: (
    <Box component="ul" sx={{ margin: 0, paddingInlineStart: 2.5 }}>
      <li>Capture the requests: passed</li>
      <li>Find the slowest request: passed</li>
      <li>Save the report: not passed</li>
      <li>Name the delayed server: not passed</li>
      <li>Restart the service: not passed</li>
    </Box>
  ),
};

/** Takes every key, as the display of a machine does, and shows the last one. */
function FakeDisplay({ display }: { display: React.Ref<HTMLDivElement> }) {
  const [last, setLast] = useState('none');
  return (
    <Box
      ref={display}
      role="application"
      aria-label="Machine display"
      tabIndex={0}
      onKeyDown={(event: KeyboardEvent) => {
        event.preventDefault();
        setLast(event.key);
      }}
      sx={{
        height: '100%',
        padding: 2,
        backgroundColor: 'common.black',
        color: 'common.white',
        fontFamily: 'monospace',
        '&:focus': {
          outline: 'var(--rc-focus-width) solid',
          outlineOffset: -2,
        },
      }}
    >
      Last key: {last}
    </Box>
  );
}

export type LabDemoProps = Partial<
  Omit<LabFrameProps, 'children' | 'onReconnect' | 'machines'>
> & { machines?: LabMachine[]; asked?: (what: string) => void };

const both = [machine('desktop', 'Workstation 01'), service];

/** The frame beside a lesson, with a caller that does what the frame asks. */
export function LabDemo({
  machines: given = both,
  asked = () => undefined,
  ...props
}: LabDemoProps) {
  const [machines, setMachines] = useState(given);
  const [activeId, setActiveId] = useState(props.activeId);
  const shown = machines.find(({ id }) => id === activeId) ?? machines[0];
  const small = useMediaQuery(learnerLayout.compactWindow);
  const [view, setView] = useState(props.view ?? 'docked');
  const [restoresTo, setRestoresTo] = useState<'docked' | 'floating'>('docked');
  const [rect, setRect] = useState<LabRect | null>(props.rect ?? null);
  const [fullScreen, setFullScreen] = useState(props.fullScreen ?? false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [startedAt] = useState(() => Date.now() - 754_000);
  const frame = useRef<LabFrameHandle>(null);
  const display = useRef<HTMLDivElement>(null);

  // Several machines can be connecting at the same time.
  const reconnecting = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = reconnecting.current;
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, []);

  const connect = (connection: LabConnection, id = shown?.id) =>
    setMachines((before) =>
      before.map((one) => (one.id === id ? { ...one, connection } : one)),
    );

  return (
    <Box sx={{ display: 'flex', height: '100vh' }}>
      <Box
        sx={{
          // A tab of its own holds the console alone.
          display: view === 'tab' ? 'none' : 'block',
          flex: 1,
          minWidth: 0,
          padding: 3,
        }}
      >
        <Typography component="h1" variant="h5">
          Find the delay
        </Typography>
        <Typography>
          Open the workstation, capture the requests and save the report.
        </Typography>
        <button
          onClick={() => {
            if (shown) frame.current?.focusConsole();
            else setMachines(both);
          }}
        >
          Open console
        </button>
        <button
          onClick={() => connect({ kind: 'lost', reason: 'UPSTREAM_TIMEOUT' })}
        >
          Lose the connection
        </button>
      </Box>
      <Box
        sx={{
          flex: { docked: '0 0 45%', tab: 1, floating: '0', full: '0' }[view],
          minWidth: 0,
          borderInlineStart: 1,
          borderColor: 'divider',
        }}
        onKeyDownCapture={(event) => {
          if (event.ctrlKey && event.altKey && event.shiftKey) {
            frame.current?.focusHeader();
          }
        }}
      >
        <LabFrame
          title="Network foundations"
          tasks={tasks}
          startedAt={startedAt}
          stack={0}
          {...props}
          narrow={small || props.narrow}
          ref={frame}
          machines={machines}
          activeId={shown?.id ?? ''}
          onShowMachine={setActiveId}
          view={view}
          restoresTo={restoresTo}
          onViewChange={(next) => {
            asked(`view ${next}`);
            if (view === 'docked' || view === 'floating') setRestoresTo(view);
            setView(next);
          }}
          onBack={() => asked('back')}
          onClose={(id) => {
            asked('close');
            if (id === shown?.id) {
              const at = machines.findIndex((one) => one.id === id);
              setActiveId((machines[at + 1] ?? machines[at - 1])?.id);
            }
            setMachines(machines.filter((one) => one.id !== id));
          }}
          fullScreen={fullScreen}
          onFullScreenChange={setFullScreen}
          rect={rect}
          onRectChange={setRect}
          onReconnect={() => {
            asked('reconnect');
            connect({ kind: 'connecting' });
            const id = shown?.id ?? '';
            clearTimeout(reconnecting.current.get(id));
            reconnecting.current.set(
              id,
              setTimeout(() => connect({ kind: 'connected' }, id), 300),
            );
          }}
          onFocusConsole={() => display.current?.focus()}
          onPaste={() => asked('paste')}
          onCtrlAltDel={() => asked('ctrl alt del')}
          keyboardOpen={keyboardOpen}
          onKeyboardToggle={() => setKeyboardOpen(!keyboardOpen)}
        >
          <FakeDisplay display={display} />
        </LabFrame>
      </Box>
    </Box>
  );
}
