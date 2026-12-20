import { ReactNode, useEffect, useState } from 'react';
import { Alert } from '@mui/material';

export const slowConnectionNoticeMs = 30_000;

/**
 * Tells the learner that the player is still waiting for the connection.
 *
 * The time starts when the waiting screen mounts this component, so it covers every step of
 * the connection. The notice ends nothing. An answer that arrives later is used as usual.
 *
 * @param children - What the learner can do, as the end of "You can keep waiting, or".
 */
export default function SlowConnectionNotice({
  children,
}: {
  children: ReactNode;
}) {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), slowConnectionNoticeMs);
    return () => clearTimeout(timer);
  }, []);

  // The status region is on the page before its text, so screen readers announce the text.
  return (
    <div role="status">
      {isSlow && (
        <Alert severity="info" role="presentation">
          The connection is taking longer than usual. You can keep waiting, or{' '}
          {children}.
        </Alert>
      )}
    </div>
  );
}
