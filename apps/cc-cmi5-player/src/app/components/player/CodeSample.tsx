import { type CodeBlockEditorProps } from '@mdxeditor/editor';
import { Box, Stack, Typography } from '@mui/material';
import { CodeMirrorEditor, ToolbarButton } from '@rapid-cmi5/ui';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** Copy the source directly so that highlighting and line numbers stay behind. */
export function CodeSample(props: CodeBlockEditorProps) {
  const [message, setMessage] = useState('');
  const copied = message === 'Copied';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.code);
      setMessage('Copied');
    } catch {
      setMessage('Could not copy. Select the code to copy it manually.');
    }
  };
  return (
    <Box
      sx={{
        my: 2,
        border: 1,
        borderColor: 'divider',
        borderRadius: 1.5,
        overflow: 'hidden',
      }}
    >
      <Stack
        direction="row"
        alignItems="center"
        flexWrap="wrap"
        gap={1}
        sx={{
          pl: 2,
          pr: 0.5,
          py: 0.5,
          bgcolor: 'action.hover',
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Typography
          variant="body2"
          component="span"
          sx={{ mr: 'auto', overflowWrap: 'anywhere' }}
        >
          {props.language || 'Plain text'}
        </Typography>
        <Typography component="span" variant="caption" aria-live="polite">
          {message}
        </Typography>
        <ToolbarButton
          label="Copy code"
          Icon={copied ? Check : Copy}
          onClick={copy}
          onBlur={() => setMessage('')}
        >
          Copy
        </ToolbarButton>
      </Stack>
      <CodeMirrorEditor {...props} />
    </Box>
  );
}
