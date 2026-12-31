import Box from '@mui/material/Box';
import { useNotifications } from '@toolpad/core';
import { type MutableRefObject, useCallback } from 'react';

export type ToasterProps = {
  message: string;
  severity?: 'error' | 'success' | 'warning' | 'info' | undefined;
  autoHideDuration?: number | undefined;
  preventDuplicate?: boolean | undefined;
};

/** The optional ref lets a caller dismiss its last message when it goes out of date. */
export const useToaster = (
  dismiss?: MutableRefObject<(() => void) | undefined>,
) => {
  const notifications = useNotifications();

  return useCallback(
    ({
      message,
      severity,
      autoHideDuration = 5000,
      preventDuplicate = true,
    }: ToasterProps) => {
      const formattedMessage = (
        <Box component="span" sx={{ whiteSpace: 'pre-line' }}>
          {message}
        </Box>
      );

      const key = notifications.show(formattedMessage, {
        key: preventDuplicate ? message : undefined,
        severity,
        autoHideDuration,
      });
      if (dismiss) dismiss.current = () => notifications.close(key);
    },
    [notifications, dismiss],
  );
};
