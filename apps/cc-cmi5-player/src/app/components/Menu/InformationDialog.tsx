import { type ReactElement, useState } from 'react';
import { useMediaQuery } from '@mui/material';
import { learnerLayout, ModalDialog, ToolbarButton } from '@rapid-cmi5/ui';
import type { LucideIcon } from 'lucide-react';

/** In the navigation drawer the action has room for its full name. */
export function InformationDialog({
  title,
  Icon,
  children,
}: {
  title: string;
  Icon: LucideIcon;
  children: ReactElement;
}) {
  const compact = useMediaQuery(learnerLayout.compactWindow);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <ToolbarButton
        label={title}
        Icon={Icon}
        iconOnly={!compact}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      />
      <ModalDialog
        title={title}
        inset
        compact
        buttons={[]}
        onDismiss={close}
        dialogProps={{ open, onClose: close, 'aria-label': title }}
        sxProps={{ pb: 3, overflowWrap: 'anywhere' }}
      >
        {children}
      </ModalDialog>
    </>
  );
}
