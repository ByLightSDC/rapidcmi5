import CloseIcon from '@mui/icons-material/Close';
import Alert from '@mui/material/Alert';
import Badge from '@mui/material/Badge';
import IconButton from '@mui/material/IconButton';
import Snackbar from '@mui/material/Snackbar';
import SnackbarContent from '@mui/material/SnackbarContent';
import Typography from '@mui/material/Typography';
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useRef,
  useState,
} from 'react';

export type ToasterProps = {
  message: string;
  severity?: 'error' | 'success' | 'warning' | 'info';
  autoHideDuration?: number;
  preventDuplicate?: boolean;
};

type Toast = ToasterProps & { id: number };

const ToasterContext = createContext<(toast: ToasterProps) => void>(() => {
  throw new Error('Wrap the app in ToasterProvider before showing a toast.');
});

export const useToaster = () => useContext(ToasterContext);

export function ToasterProvider({ children }: PropsWithChildren) {
  const [queue, setQueue] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const show = useCallback((props: ToasterProps) => {
    const toast = { ...props, id: nextId.current++ };
    setQueue((pending) => {
      if (
        toast.preventDuplicate !== false &&
        pending.some(
          (item) =>
            item.preventDuplicate !== false && item.message === toast.message,
        )
      ) {
        return pending;
      }
      return [...pending, toast];
    });
  }, []);

  const current = queue[0];
  const message = current && (
    <Typography sx={{ whiteSpace: 'pre-line' }}>{current.message}</Typography>
  );
  const dismiss = () => {
    setQueue((pending) =>
      pending[0] === current ? pending.slice(1) : pending,
    );
  };

  return (
    <ToasterContext.Provider value={show}>
      {children}
      {current && (
        <Snackbar
          key={current.id}
          open
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          autoHideDuration={current.autoHideDuration ?? 5000}
          onClose={(_, reason) => {
            if (reason !== 'clickaway') dismiss();
          }}
        >
          <Badge
            badgeContent={queue.length > 1 ? queue.length : null}
            color="primary"
            sx={{ width: '100%' }}
          >
            {current.severity ? (
              <Alert
                severity={current.severity}
                onClose={dismiss}
                sx={{ width: '100%' }}
              >
                {message}
              </Alert>
            ) : (
              <SnackbarContent
                message={message}
                action={
                  <IconButton
                    size="small"
                    aria-label="Close"
                    color="inherit"
                    onClick={dismiss}
                  >
                    <CloseIcon fontSize="small" />
                  </IconButton>
                }
              />
            )}
          </Badge>
        </Snackbar>
      )}
    </ToasterContext.Provider>
  );
}
