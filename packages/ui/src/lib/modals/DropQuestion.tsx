import { ModalDialog } from './ModalDialog';

export function DropQuestion({
  message,
  testId,
  onCancel,
  onConfirm,
}: {
  message: string;
  testId?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <ModalDialog
      testId={testId}
      title="Drop your changes?"
      onDismiss={onCancel}
      message={message}
      buttons={['Keep editing', 'Drop changes']}
      handleAction={(index) => (index === 1 ? onConfirm() : onCancel())}
      dialogProps={{
        open: true,
        sx: { zIndex: 'tooltip' },
      }}
    />
  );
}
