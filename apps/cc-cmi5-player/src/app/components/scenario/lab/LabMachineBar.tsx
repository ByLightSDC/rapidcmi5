import { useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { controlSizes, learnerLayout, ToolButton } from '@rapid-cmi5/ui';
import Box from '@mui/material/Box';
import { visuallyHidden } from '@mui/utils';
import { ConsoleLabel } from './ConsoleLabel';
import { LabTextButton, lowWindow, smallBar } from './LabButton';
import { connectionText, type LabMachine } from './labTypes';

interface LabMachineBarProps {
  machines: LabMachine[];
  activeId: string;
  onShowMachine: (id: string) => void;
  onClose?: (id: string) => void;
  panelId: string;
}

/** Switches between the open machines. It also carries the name of a single one. */
export function LabMachineBar({
  machines,
  activeId,
  onShowMachine,
  onClose,
  panelId,
}: LabMachineBarProps) {
  const hint = useId();
  const tabs = useRef(new Map<string, HTMLButtonElement>());

  useLayoutEffect(() => {
    const tab = tabs.current.get(activeId)?.parentElement;
    const bar = tab?.parentElement;
    if (!tab || !bar) return;
    const reveal = () => {
      const bounds = bar.getBoundingClientRect();
      const item = tab.getBoundingClientRect();
      if (item.top < bounds.top) bar.scrollTop += item.top - bounds.top;
      else if (item.bottom > bounds.bottom)
        bar.scrollTop += item.bottom - bounds.bottom;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(bar);
    observer.observe(tab);
    return () => observer.disconnect();
  }, [activeId, machines.length]);

  const close = (at: number, byKeyboard: boolean) => {
    const next = machines[at + 1] ?? machines[at - 1];
    if (next && (byKeyboard || machines[at].id === activeId)) {
      tabs.current.get(next.id)?.focus();
    }
    onClose?.(machines[at].id);
  };
  const navigate = (event: KeyboardEvent, at: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const last = machines.length - 1;
    let next;
    switch (event.key) {
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      case 'ArrowLeft':
        next = at === 0 ? last : at - 1;
        break;
      case 'ArrowRight':
        next = at === last ? 0 : at + 1;
        break;
      case 'Delete':
        if (!onClose) return;
        event.preventDefault();
        if (!event.repeat) close(at, true);
        return;
      default:
        return;
    }
    event.preventDefault();
    const { id } = machines[next];
    tabs.current.get(id)?.focus();
    onShowMachine(id);
  };
  return (
    <>
      {onClose && (
        <span hidden id={hint}>
          Press Delete to close this console.
        </span>
      )}
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 0.5,
          // Keep three rows in reach on a phone, including their touch targets.
          maxHeight: (theme) =>
            `calc(${3 * controlSizes.touch}px + ${theme.spacing(2)})`,
          overflow: 'auto',
          paddingInline: 1.5,
          paddingBlock: 0.5,
          '@media (pointer: coarse)': { paddingBlock: 0.25 },
          borderTop: 1,
          borderColor: 'divider',
          backgroundColor: 'action.disabledBackground',
          [smallBar]: { paddingInline: 0.75 },
          [lowWindow]: {
            paddingBlock: 0.25,
            maxHeight: learnerLayout.lab.lowTabsHeight,
          },
        }}
      >
        {/* Only tabs belong to the tab list. Each close button sits beside its tab. */}
        <Box
          role="tablist"
          aria-label="Consoles"
          sx={visuallyHidden}
          aria-owns={machines
            .map((_, index) => `${panelId}-tab-${index}`)
            .join(' ')}
        />
        {machines.map(({ id, name, protocol, connection }, index) => {
          const selected = id === activeId;
          return (
            <Box
              key={id}
              role="presentation"
              sx={{
                display: 'flex',
                alignItems: 'center',
                maxWidth: '100%',
                border: 1,
                borderColor: selected ? 'divider' : 'transparent',
                borderRadius: 'var(--rc-control-radius)',
                bgcolor: selected ? 'background.paper' : 'transparent',
                pr: onClose ? 0.5 : 0,
              }}
            >
              <LabTextButton
                role="tab"
                id={`${panelId}-tab-${index}`}
                ref={(node) => {
                  if (node) tabs.current.set(id, node);
                  else tabs.current.delete(id);
                }}
                aria-selected={selected}
                aria-controls={panelId}
                aria-describedby={onClose ? hint : undefined}
                aria-keyshortcuts={onClose ? 'Delete' : undefined}
                tabIndex={selected ? 0 : -1}
                title={name}
                onClick={() => onShowMachine(id)}
                onKeyDown={(event) => navigate(event, index)}
                sx={{
                  flex: '0 1 auto',
                  fontSize: learnerLayout.detailText,
                  color: selected ? 'primary.main' : 'text.secondary',
                }}
              >
                <ConsoleLabel name={name} protocol={protocol} />
                {connection.kind !== 'connected' && (
                  <Box
                    component="span"
                    sx={{
                      flex: 'none',
                      typography: 'caption',
                      color: 'text.secondary',
                    }}
                  >
                    {connection.kind === 'lost'
                      ? 'Disconnected'
                      : connectionText(connection)}
                  </Box>
                )}
              </LabTextButton>
              {onClose && (
                <ToolButton
                  compact
                  Icon={X}
                  label={`Close ${name}`}
                  tabIndex={-1}
                  onMouseDown={(event) => {
                    // Closing a background tab leaves typing with the current machine.
                    if (!selected) event.preventDefault();
                  }}
                  onClick={(event) => {
                    if (event.detail <= 1) close(index, event.detail === 0);
                  }}
                />
              )}
            </Box>
          );
        })}
      </Box>
    </>
  );
}
