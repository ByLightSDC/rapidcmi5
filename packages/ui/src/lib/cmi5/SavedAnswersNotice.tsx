import Alert from '@mui/material/Alert';

/** Shown for as long as the stored answers are neither on the page nor replaced. */
export function SavedAnswersNotice() {
  return (
    <Alert severity="warning" sx={{ marginBottom: 2 }}>
      We could not show any answers you saved earlier. If there are some, they
      stay saved until you answer or reset, and are then replaced.
    </Alert>
  );
}
