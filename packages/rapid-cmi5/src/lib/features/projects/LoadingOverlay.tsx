import { useEffect, useId, useState } from 'react';
import { Modal, Stack, Typography } from '@mui/material';
import { editorBar, projectFiles } from '@rapid-cmi5/ui';
import { BrandMark } from '../../shared/BrandMark';

function ProjectWait({ message }: { message: string }) {
  const title = useId();
  const [visible, setVisible] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const show = setTimeout(() => setVisible(true), 300);
    const hint = setTimeout(() => setSlow(true), 8000);
    return () => {
      clearTimeout(show);
      clearTimeout(hint);
    };
  }, []);

  if (!visible) return null;

  return (
    <Modal open hideBackdrop>
      <Stack
        role="dialog"
        aria-modal="true"
        aria-labelledby={title}
        tabIndex={-1}
        sx={{
          ...projectFiles.loader,
          height: '100%',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 'var(--rc-gap)',
          p: 'var(--rc-page-pad)',
          textAlign: 'center',
          overflowWrap: 'anywhere',
          overflowY: 'auto',
          outline: 'none',
        }}
      >
        <BrandMark size={editorBar.headerMark} />
        <Typography id={title}>{message}</Typography>
        {slow && (
          <Typography variant="body2" color="text.secondary">
            Still working. A slow connection can take longer.
          </Typography>
        )}
      </Stack>
    </Modal>
  );
}

export function ProjectLoadingOverlay({
  projectName,
}: {
  projectName?: string;
}) {
  const message = `Opening ${projectName?.trim() || 'the project'}…`;
  return <ProjectWait key={message} message={message} />;
}
