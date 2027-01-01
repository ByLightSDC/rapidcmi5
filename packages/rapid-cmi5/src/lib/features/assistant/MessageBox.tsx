import { forwardRef, useState } from 'react';
import Box from '@mui/material/Box';
import InputBase from '@mui/material/InputBase';
import type { AssistantId, AssistantInfo } from '@rapid-cmi5/cmi5-build-common';
import {
  ActionMenu,
  chatLayout,
  isInputMethodKey,
  ToolbarButton,
  ToolButton,
} from '@rapid-cmi5/ui';
import { ArrowUp, ChevronDown, Square } from 'lucide-react';

interface MessageBoxProps {
  value: string;
  onChange: (value: string) => void;
  canSend: boolean;
  onSend: () => void;
  onStop: () => void;
  isWorking: boolean;
  /** What a message is about. */
  context: string;
  placeholder?: string;
  assistants: AssistantInfo[];
  assistant: AssistantInfo | undefined;
  onChoose: (id: AssistantId) => void;
  /** Called when the menu opens, because an assistant can be new on this computer. */
  onLook: () => void;
  menuNote: string;
}

/** Where the author writes to the assistant, and the assistant is chosen. */
export const MessageBox = forwardRef<HTMLTextAreaElement, MessageBoxProps>(
  function MessageBox(
    {
      value,
      onChange,
      canSend,
      onSend,
      onStop,
      isWorking,
      context,
      placeholder,
      assistants,
      assistant,
      onChoose,
      onLook,
      menuNote,
    },
    ref,
  ) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    return (
      <Box sx={chatLayout.box}>
        <InputBase
          multiline
          maxRows={chatLayout.inputRows}
          inputRef={ref}
          inputProps={{ 'aria-label': 'Message' }}
          placeholder={placeholder ?? 'Ask or describe a change'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            if (isInputMethodKey(event.nativeEvent)) return;
            event.preventDefault();
            onSend();
          }}
          sx={chatLayout.input}
        />
        <Box sx={chatLayout.tools}>
          <Box
            sx={chatLayout.context}
            data-selected={context === 'Selected text' || undefined}
          >
            {context}
          </Box>
          {assistant && (
            <ToolbarButton
              size="small"
              iconEnd
              Icon={ChevronDown}
              label={`Assistant: ${assistant.name}`}
              hint="Choose the assistant"
              aria-haspopup="menu"
              aria-expanded={anchor !== null}
              onClick={(event) => {
                setAnchor(event.currentTarget);
                onLook();
              }}
            >
              {assistant.name}
            </ToolbarButton>
          )}
          <ToolButton
            variant="round"
            Icon={isWorking ? Stop : ArrowUp}
            label={isWorking ? 'Stop' : 'Send'}
            tooltipPlacement="top"
            disabled={!isWorking && !(canSend && value.trim())}
            keepFocusable
            onClick={isWorking ? onStop : onSend}
          />
        </Box>
        <ActionMenu
          label="Assistant"
          opensAbove
          anchorEl={anchor}
          onClose={() => setAnchor(null)}
          note={menuNote}
          groups={[
            {
              items: assistants.map(({ id, name }) => ({
                id,
                label: name,
                checked: id === assistant?.id,
                onSelect: () => onChoose(id),
              })),
            },
          ]}
        />
      </Box>
    );
  },
);

/** The usual sign for Stop is a filled square. */
function Stop() {
  return <Square size={chatLayout.stopIcon} fill="currentColor" />;
}
