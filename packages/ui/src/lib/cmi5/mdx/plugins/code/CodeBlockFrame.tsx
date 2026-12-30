import { Box, Stack, Typography } from '@mui/material';
import { ToolbarButton } from '../../../../inputs/buttons/ToolButton';
import {
  controlSizes,
  learnerLayout,
  readingLayout,
} from '../../../../styles/theme';
import { Check, Copy } from 'lucide-react';
import { useState, type ReactNode } from 'react';

/** Copy the source directly so that highlighting and line numbers stay behind. */
export function CodeBlockFrame({
  code,
  language,
  tools,
  children,
}: {
  code: string;
  language: string;
  tools?: ReactNode;
  children: ReactNode;
}) {
  const [message, setMessage] = useState('');
  const copied = message === 'Copied';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setMessage('Copied');
    } catch {
      setMessage('Could not copy. Select the code to copy it manually.');
    }
  };
  return (
    <Box
      role="group"
      aria-label="Code block"
      sx={{
        my: 2,
        border: 1,
        borderColor: 'divider',
        borderRadius: `${learnerLayout.codeRadius}px`,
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
          pr: 1,
          py: 0.25,
          bgcolor: 'var(--rc-subtle)',
          '& > button': {
            px: 1.25,
            gap: 0.75,
            fontWeight: 500,
            letterSpacing: 'inherit',
            '& svg': {
              width: controlSizes.smallIcon,
              height: controlSizes.smallIcon,
            },
          },
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        {tools || (
          <Typography
            variant="body2"
            component="span"
            sx={{
              mr: 'auto',
              overflowWrap: 'anywhere',
              fontSize: controlSizes.text,
              lineHeight: readingLayout.leading,
              color: 'var(--rc-muted)',
            }}
          >
            {language || 'Plain text'}
          </Typography>
        )}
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
      {children}
    </Box>
  );
}
