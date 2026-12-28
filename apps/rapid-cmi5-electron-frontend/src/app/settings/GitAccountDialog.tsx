import { useContext, useId, useRef, useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { CircleAlert } from 'lucide-react';
import {
  checkGitAccount,
  readServerAddress,
  type GitAccount,
  type Problems,
} from '@rapid-cmi5/cmi5-build-common';
import { ModalDialog } from '@rapid-cmi5/ui';
import { UserConfigContext } from '../contexts/UserConfigContext';
import { reasonOf } from './settingsChecks';

export type GitAccountTask =
  | { kind: 'add' }
  | { kind: 'replace'; origin: string; username: string }
  /** Names the server of a token that an earlier version saved. */
  | { kind: 'bind' };

const titles: Record<GitAccountTask['kind'], string> = {
  add: 'Add Git account',
  replace: 'Replace token',
  bind: 'Choose server',
};

/** Asks for one Git sign-in. Save is the author's consent to keep it. */
export function GitAccountDialog({
  task,
  consent,
  onClose,
  onSaved,
}: {
  task: GitAccountTask;
  /** Where the token is kept and until when. */
  consent: string;
  onClose: () => void;
  onSaved: (origin: string) => void;
}) {
  const { gitAccounts, saveGitAccount, bindGitAccount } =
    useContext(UserConfigContext);
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [account, setAccount] = useState<GitAccount>({
    origin: task.kind === 'replace' ? task.origin : '',
    username: task.kind === 'replace' ? task.username : '',
    password: '',
  });
  const [problems, setProblems] = useState<Problems<GitAccount>>({});
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const isWriting = useRef(false);

  const check = (): string | undefined => {
    let found: Problems<GitAccount> = {};
    let origin: string | undefined;
    if (task.kind === 'bind') {
      const read = readServerAddress(account.origin);
      if ('url' in read) origin = read.url.origin;
      else found = { origin: read.problem };
    } else {
      const checked = checkGitAccount(account);
      if ('value' in checked) origin = checked.value.origin;
      else found = checked.problems;
    }
    const isTaken =
      gitAccounts.unreadable.includes(origin ?? '') ||
      gitAccounts.accounts.some((saved) => saved.origin === origin);
    if (origin && task.kind !== 'replace' && isTaken) {
      found = {
        origin: `A token is already saved for ${origin}. Replace or remove that one.`,
      };
    }
    setProblems(found);
    const first = (['origin', 'username', 'password'] as const).find(
      (name) => found[name],
    );
    if (!first) return origin;
    formRef.current
      ?.querySelector<HTMLInputElement>(`input[name="${first}"]`)
      ?.focus();
    return undefined;
  };

  const submit = async () => {
    if (isWriting.current) return;
    setFailure('');
    const origin = check();
    if (!origin) return;
    isWriting.current = true;
    setSaving(true);
    try {
      if (task.kind === 'bind') await bindGitAccount(origin);
      else await saveGitAccount({ ...account, origin });
      onSaved(origin);
    } catch (error) {
      setFailure(
        `${task.kind === 'bind' ? 'The server was not saved.' : 'The token was not saved.'} ${reasonOf(error)}`,
      );
      isWriting.current = false;
      setSaving(false);
    }
  };

  const field = (name: keyof GitAccount, label: string) => ({
    id: `${id}-${name}`,
    name,
    label,
    value: account[name],
    error: !!problems[name],
    helperText: problems[name],
    fullWidth: true,
    size: 'small' as const,
    onChange: (event: { target: { value: string } }) => {
      setAccount({ ...account, [name]: event.target.value });
      setProblems({ ...problems, [name]: undefined });
    },
  });
  const labels = { inputLabel: { shrink: true } };

  return (
    <ModalDialog
      testId="git-account-dialog"
      title={<span id={`${id}-title`}>{titles[task.kind]}</span>}
      maxWidth="xs"
      buttons={['Cancel', 'Save']}
      disableButtons={saving}
      handleAction={(index) => (index === 1 ? submit() : onClose())}
      dialogProps={{
        open: true,
        fullWidth: true,
        'aria-labelledby': `${id}-title`,
        // It stands above Settings, which is raised above the usual dialogs.
        sx: { zIndex: 'tooltip' },
        onClose: (_event, reason) => {
          if (reason === 'escapeKeyDown' && !saving) onClose();
        },
      }}
    >
      <Box
        ref={formRef}
        component="form"
        noValidate
        autoComplete="off"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          return submit();
        }}
        sx={{
          display: 'grid',
          gap: 'var(--rc-row)',
          padding: 'var(--rc-row) var(--rc-panel-pad)',
        }}
      >
        <TextField
          {...field('origin', 'Server address')}
          autoFocus={task.kind !== 'replace'}
          placeholder="https://git.example.com"
          slotProps={{
            ...labels,
            input: { readOnly: task.kind === 'replace' },
          }}
        />
        {task.kind !== 'bind' && (
          <>
            <TextField
              {...field('username', 'User name')}
              autoComplete="off"
              slotProps={labels}
            />
            <TextField
              {...field('password', 'Token')}
              type="password"
              autoFocus={task.kind === 'replace'}
              // Keeps the password manager of the browser from filling it in.
              autoComplete="new-password"
              slotProps={labels}
            />
          </>
        )}
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {consent} It is offered only for projects on this server.
        </Typography>
        {failure && (
          <Alert
            severity="error"
            icon={<CircleAlert size={20} />}
            sx={{ overflowWrap: 'anywhere' }}
          >
            {failure}
          </Alert>
        )}
        {/* Enter in a field presses the last button of the dialog. */}
        <button type="submit" hidden />
      </Box>
    </ModalDialog>
  );
}
