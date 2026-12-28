import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import CircularProgress from '@mui/material/CircularProgress';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { CircleAlert } from 'lucide-react';
import type {
  GitUserConfig,
  Problems,
  SSOConfig,
} from '@rapid-cmi5/cmi5-build-common';
import { ButtonMinorUi } from '@rapid-cmi5/ui';
import { AuthContext, type SignInStatus } from '../contexts/AuthContext';
import {
  UserConfigContext,
  type SettingName,
} from '../contexts/UserConfigContext';
import { GitAccountDialog, type GitAccountTask } from './GitAccountDialog';
import {
  largestImport,
  readSignInFile,
  reasonOf,
  signInLabels,
} from './settingsChecks';
import type { SettingsField } from './usePreferences';

export interface IntegrationsPaneProps {
  isDesktop: boolean;
  author: GitUserConfig;
  onAuthorChange: (change: Partial<GitUserConfig>) => void;
  signIn: SSOConfig;
  onSignInChange: (change: Partial<SSOConfig>) => void;
  problems: Problems<GitUserConfig> & Problems<SSOConfig>;
  /** The field that gets the focus once, after an Apply that it stopped. */
  fieldToFocus: SettingsField | undefined;
  onFieldFocused: () => void;
}

const placeholders: Partial<Record<keyof SSOConfig, string>> = {
  keycloakUrl: 'https://sign-in.example.com/auth/',
  redirectUrl: 'https://app.example.com/callback',
  rangeRestApiUrl: 'https://service.example.com',
  quizBankApiUrl: 'https://quiz-bank.example.com',
};

const signInTextFields = [
  'keycloakUrl',
  'redirectUrl',
  'rangeRestApiUrl',
  'keycloakRealm',
  'keycloakClientId',
  'keycloakScope',
  'quizBankApiUrl',
] as const;

/** Commit author, the Git sign-in of each server, and the desktop sign-in. */
export function IntegrationsPane({
  isDesktop,
  author,
  onAuthorChange,
  signIn,
  onSignInChange,
  problems,
  fieldToFocus,
  onFieldFocused,
}: IntegrationsPaneProps) {
  const paneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fieldToFocus) return;
    paneRef.current
      ?.querySelector<HTMLInputElement>(`input[name="${fieldToFocus}"]`)
      ?.focus();
    onFieldFocused();
  }, [fieldToFocus, onFieldFocused]);

  return (
    <Stack ref={paneRef} sx={{ gap: 'var(--rc-panel-pad)' }}>
      <Group
        title="Commit author"
        description="Git writes this name and email into your commits."
        setting="gitUser"
      >
        <Fields>
          <Field
            name="authorName"
            label="Author name"
            autoComplete="name"
            value={author.authorName}
            problem={problems.authorName}
            onChange={(authorName) => onAuthorChange({ authorName })}
          />
          <Field
            name="authorEmail"
            label="Author email"
            autoComplete="email"
            value={author.authorEmail}
            problem={problems.authorEmail}
            onChange={(authorEmail) => onAuthorChange({ authorEmail })}
          />
        </Fields>
      </Group>
      <Group
        title="Git account"
        description="A token is offered only for projects on the server it is saved for."
        setting="gitAccounts"
      >
        <GitAccounts isDesktop={isDesktop} />
      </Group>
      {isDesktop ? (
        <Group title="Desktop sign-in" setting="ssoConfig">
          <SignIn
            signIn={signIn}
            onChange={onSignInChange}
            problems={problems}
          />
        </Group>
      ) : (
        <Group title="Desktop sign-in">
          <Typography variant="body2">Available in the desktop app</Typography>
        </Group>
      )}
    </Stack>
  );
}

/** One part of the pane. It waits for its own setting and hides no other part. */
function Group({
  title,
  description,
  setting,
  children,
}: {
  title: string;
  description?: string;
  setting?: SettingName;
  children: ReactNode;
}) {
  const titleId = useId();
  const { reads, readAgain } = useContext(UserConfigContext);
  const read = setting && reads[setting];
  return (
    <Stack
      component="section"
      aria-labelledby={titleId}
      sx={{ gap: 'var(--rc-row)', alignItems: 'stretch' }}
    >
      <Box>
        <Typography
          id={titleId}
          component="h4"
          sx={{
            color: 'var(--rc-heading)',
            fontFamily: 'var(--rc-heading-font)',
            fontWeight: 'var(--rc-heading-weight)',
          }}
        >
          {title}
        </Typography>
        {description && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {description}
          </Typography>
        )}
      </Box>
      {read?.state === 'loading' && (
        <CircularProgress size={24} aria-label={`Reading ${title}`} />
      )}
      {setting && read?.state === 'failed' && (
        <Stack sx={{ gap: 'var(--rc-row)', alignItems: 'flex-start' }}>
          <Problem>This could not be read. {reasonOf(read.error)}</Problem>
          <ButtonMinorUi onClick={() => readAgain(setting)}>
            Try again
          </ButtonMinorUi>
        </Stack>
      )}
      {(!read || read.state === 'loaded') && children}
    </Stack>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <Alert
      severity="error"
      icon={<CircleAlert size={20} />}
      sx={{ width: '100%', overflowWrap: 'anywhere' }}
    >
      {children}
    </Alert>
  );
}

/** Two columns where there is room for them. */
function Fields({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(14rem, 100%), 1fr))',
        gap: 'var(--rc-row)',
      }}
    >
      {children}
    </Box>
  );
}

function Field({
  name,
  label,
  value,
  problem,
  onChange,
  ...input
}: {
  name: SettingsField;
  label: string;
  value: string;
  problem?: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <TextField
      id={id}
      name={name}
      label={label}
      value={value}
      error={!!problem}
      helperText={problem}
      size="small"
      fullWidth
      autoComplete="off"
      slotProps={{ inputLabel: { shrink: true } }}
      onChange={(event) => onChange(event.target.value)}
      {...input}
    />
  );
}

/** The servers with a saved token. These actions do not wait for Apply. */
function GitAccounts({ isDesktop }: { isDesktop: boolean }) {
  const { gitAccounts, removeGitAccount } = useContext(UserConfigContext);
  const { accounts, unreadable, hasUnboundAccount, keptAfterRestart } =
    gitAccounts;
  const [task, setTask] = useState<GitAccountTask>();
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [removing, setRemoving] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const [rowToFocus, setRowToFocus] = useState<number>();

  // The button that was pressed is gone with its row, so the focus goes to the
  // row that took its place, or to Add after the last one.
  useEffect(() => {
    if (rowToFocus === undefined) return;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>(
      'button[data-row-end]',
    );
    if (buttons?.length) {
      buttons[Math.min(rowToFocus, buttons.length - 1)].focus();
    }
    setRowToFocus(undefined);
  }, [rowToFocus]);

  const remove = async (origin: string | null, row: number) => {
    if (removing) return;
    setRemoving(true);
    setMessage('');
    setProblem('');
    try {
      await removeGitAccount(origin);
      setMessage(
        origin
          ? `The token for ${origin} was removed.`
          : 'The saved token was removed.',
      );
      setRowToFocus(row);
    } catch (error) {
      setProblem(`The token was not removed. ${reasonOf(error)}`);
    } finally {
      setRemoving(false);
    }
  };

  const open = (next: GitAccountTask) => {
    setMessage('');
    setProblem('');
    setTask(next);
  };

  const rows = [
    ...(hasUnboundAccount
      ? [
          {
            origin: null,
            text: keptAfterRestart
              ? 'A saved token has no server yet. Choose the server it belongs to.'
              : 'A saved token has no server yet. The server you choose is used until the app closes.',
            detail: undefined,
            action: 'Choose server',
            task: { kind: 'bind' } as const,
          },
        ]
      : []),
    ...accounts.map(({ origin, username }) => ({
      origin,
      text: `A token is saved for ${origin}`,
      detail: `User name: ${username}`,
      action: 'Replace',
      task: { kind: 'replace', origin, username } as const,
    })),
    ...unreadable.map((origin) => ({
      origin,
      text: `The token for ${origin} cannot be read on this computer now.`,
      detail: undefined,
      action: 'Replace',
      task: { kind: 'replace', origin, username: '' } as const,
    })),
  ];

  return (
    <Stack
      ref={listRef}
      sx={{ gap: 'var(--rc-row)', alignItems: 'flex-start' }}
    >
      {!rows.length && (
        <Typography variant="body2">No Git account yet</Typography>
      )}
      {rows.length > 0 && (
        <Stack
          component="ul"
          sx={{ width: '100%', margin: 0, padding: 0, listStyle: 'none' }}
        >
          {rows.map((row, index) => (
            <Box
              component="li"
              key={row.origin ?? 'no server'}
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 'var(--rc-gap)',
                paddingBlock: 'var(--rc-gap)',
                borderBlockEnd: '1px solid var(--rc-seam)',
              }}
            >
              <Box sx={{ flex: '1 1 14rem', minWidth: 0 }}>
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                  {row.text}
                </Typography>
                {row.detail && (
                  <Typography
                    variant="body2"
                    sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}
                  >
                    {row.detail}
                  </Typography>
                )}
              </Box>
              <ButtonMinorUi
                aria-label={
                  row.origin
                    ? `${row.action} token for ${row.origin}`
                    : undefined
                }
                onClick={() => open(row.task)}
              >
                {row.action}
              </ButtonMinorUi>
              <ButtonMinorUi
                data-row-end
                aria-label={
                  row.origin
                    ? `Remove token for ${row.origin}`
                    : 'Remove saved token'
                }
                onClick={() => remove(row.origin, index)}
              >
                Remove
              </ButtonMinorUi>
            </Box>
          ))}
        </Stack>
      )}
      <ButtonMinorUi
        data-row-end={rows.length ? undefined : true}
        onClick={() => open({ kind: 'add' })}
      >
        Add Git account
      </ButtonMinorUi>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {storageText(isDesktop, keptAfterRestart)} These buttons act at once.
      </Typography>
      <Typography
        role="status"
        variant="body2"
        sx={{ overflowWrap: 'anywhere' }}
      >
        {message}
      </Typography>
      {problem && <Problem>{problem}</Problem>}
      {task && (
        <GitAccountDialog
          task={task}
          consent={
            task.kind === 'bind' && !keptAfterRestart
              ? 'This computer has no secure storage, so this server is used until the app closes. The token stays saved as it is.'
              : storageText(isDesktop, keptAfterRestart)
          }
          onClose={() => setTask(undefined)}
          onSaved={(origin) => {
            setTask(undefined);
            setMessage(`The token is saved for ${origin}.`);
          }}
        />
      )}
    </Stack>
  );
}

/** Says where a token is kept and until when. */
function storageText(isDesktop: boolean, keptAfterRestart: boolean): string {
  if (!isDesktop) {
    return 'Tokens are kept in this tab only and are gone after a reload.';
  }
  return keptAfterRestart
    ? 'Tokens are kept encrypted on this computer.'
    : 'This computer has no secure storage, so tokens are kept for this session only and are gone when the app closes.';
}

const statusTexts: Record<SignInStatus, string> = {
  'signed-in': 'Signed in',
  'signing-in': 'Signing in…',
  'signed-out': 'Signed out',
  expired: 'Signed out: session expired',
};

function SignIn({
  signIn,
  onChange,
  problems,
}: {
  signIn: SSOConfig;
  onChange: (change: Partial<SSOConfig>) => void;
  problems: Problems<SSOConfig>;
}) {
  const { ssoConfig, gitAccounts } = useContext(UserConfigContext);
  const { signInStatus, authError, login, logout } = useContext(AuthContext);
  const fileRef = useRef<HTMLInputElement>(null);
  const [imported, setImported] = useState('');
  const [importProblem, setImportProblem] = useState('');
  // The file that was chosen last. An earlier one that is read later, or one
  // that is read after the author left the section, changes nothing.
  const latestFile = useRef<File>();
  useEffect(
    () => () => {
      latestFile.current = undefined;
    },
    [],
  );

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const { files } = event.target;
    const file = files?.[0];
    if (!file) return;
    latestFile.current = file;
    // The same file can then be chosen again.
    event.target.value = '';
    setImported('');
    setImportProblem('');
    try {
      if (file.size > largestImport) {
        setImportProblem('The file is too large for sign-in settings.');
        return;
      }
      const text = await file.text();
      if (latestFile.current !== file) return;
      const result = readSignInFile(text, ssoConfig);
      if ('problem' in result) {
        setImportProblem(result.problem);
        return;
      }
      onChange(result.values);
      setImported(
        [
          'The fields are filled in. Apply settings saves them.',
          result.unknown.length &&
            `Not used: ${result.unknown
              .slice(0, 5)
              .map((name) => name.slice(0, 40))
              .join(', ')}${result.unknown.length > 5 ? ' and more' : ''}.`,
        ]
          .filter(Boolean)
          .join(' '),
      );
    } catch (error) {
      if (latestFile.current !== file) return;
      setImportProblem(`The file could not be read. ${reasonOf(error)}`);
    }
  };

  const isIn = signInStatus === 'signed-in';
  return (
    <Stack sx={{ gap: 'var(--rc-row)', alignItems: 'flex-start' }}>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 'var(--rc-row)',
        }}
      >
        <Typography role="status" variant="body2">
          {statusTexts[signInStatus]}
        </Typography>
        <ButtonMinorUi
          disabled={!ssoConfig.ssoEnabled && !isIn}
          onClick={() => (isIn ? logout() : login())}
        >
          {isIn ? 'Sign out' : 'Sign in'}
        </ButtonMinorUi>
      </Box>
      {!isIn && authError?.error && (
        <Problem>The sign-in failed. {authError.error}</Problem>
      )}
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        Sign in and Sign out act at once, with the settings that were applied
        last. New settings need a new sign-in.
        {!gitAccounts.keptAfterRestart &&
          ' This computer has no secure storage, so you sign in again each time the app starts.'}
      </Typography>
      <FormControlLabel
        control={
          <Checkbox
            name="ssoEnabled"
            checked={signIn.ssoEnabled}
            onChange={(_event, ssoEnabled) => onChange({ ssoEnabled })}
          />
        }
        label={signInLabels.ssoEnabled}
      />
      <Box sx={{ width: '100%' }}>
        <Fields>
          {signInTextFields.map((name) => (
            <Field
              key={name}
              name={name}
              label={signInLabels[name]}
              placeholder={placeholders[name]}
              value={signIn[name] ?? ''}
              problem={problems[name]}
              onChange={(value) => onChange({ [name]: value })}
            />
          ))}
        </Fields>
      </Box>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        aria-label="Sign-in settings file"
        hidden
        onChange={importFile}
      />
      <ButtonMinorUi onClick={() => fileRef.current?.click()}>
        Import JSON
      </ButtonMinorUi>
      <Typography
        role="status"
        variant="body2"
        sx={{ overflowWrap: 'anywhere' }}
      >
        {imported}
      </Typography>
      {importProblem && <Problem>{importProblem}</Problem>}
    </Stack>
  );
}
