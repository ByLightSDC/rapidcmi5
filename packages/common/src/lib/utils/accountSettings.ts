import type { GitAccount, GitUserConfig, SSOConfig } from '../types/user';
import { readServerAddress, serverOf } from './serverAddress';

/** What is wrong with each field, in words for the author. */
export type Problems<T> = Partial<Record<keyof T, string>>;

/** Settings that were checked, or what has to change first. */
export type Checked<T> = { value: T } | { problems: Problems<T> };

/** The addresses of the sign-in settings, in the order they are shown. */
export const signInAddresses = [
  'keycloakUrl',
  'redirectUrl',
  'rangeRestApiUrl',
  'quizBankApiUrl',
] as const;

const addressLimit = 2048;
const nameLimit = 500;
const signInTokenLimit = 10_000;
const required = 'This field is required.';

function textProblem(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string') return 'Must be text.';
  if (value.length > limit) return `Must have at most ${limit} characters.`;
  if (/\p{Cc}/u.test(value)) return 'Remove line breaks and tabs.';
  return undefined;
}

function neededTextProblem(value: unknown, limit: number): string | undefined {
  return typeof value === 'string' && !value.trim()
    ? required
    : textProblem(value, limit);
}

export const emailRegex =
  /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;

/** Checks the form of an email address. An empty one is not judged here. */
export function emailProblem(email: string): string | undefined {
  const problem = textProblem(email, nameLimit);
  if (problem) return problem;
  return !email || (!/[<>]/.test(email) && emailRegex.test(email))
    ? undefined
    : 'Enter an email address such as name@example.com.';
}

/** The settings when no field has a problem, else the problems. */
function answer<T>(value: T, problems: Problems<T>): Checked<T> {
  return Object.values(problems).some(Boolean) ? { problems } : { value };
}

const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? { ...value } : {};

/**
 * Checks who makes the commits. Both fields may be empty, which saves no
 * author. One of them may be empty only where the other one is all that is known.
 */
export function checkGitAuthor(
  value: unknown,
  { mayBeHalf = false } = {},
): Checked<GitUserConfig> {
  const { authorName, authorEmail } = fieldsOf(value);
  const isNeeded = !mayBeHalf && (authorName || authorEmail);
  const check = isNeeded ? neededTextProblem : textProblem;
  const nameProblem = check(authorName, nameLimit);
  return answer(
    {
      authorName: String(authorName).trim(),
      authorEmail: String(authorEmail).trim(),
    },
    {
      authorName:
        nameProblem ??
        // Git writes the email between these characters.
        (/[<>]/.test(String(authorName)) ? 'Remove "<" and ">".' : undefined),
      authorEmail:
        check(authorEmail, nameLimit) ??
        emailProblem(String(authorEmail).trim()),
    },
  );
}

/** Checks a Git sign-in. Any address on the server may be given, and its origin is kept. */
export function checkGitAccount(value: unknown): Checked<GitAccount> {
  const { origin, username, password } = fieldsOf(value);
  const address = typeof origin === 'string' ? origin : '';
  const read = readServerAddress(address);
  return answer(
    {
      origin: serverOf(address) ?? '',
      username: String(username).trim(),
      password: String(password),
    },
    {
      origin:
        neededTextProblem(origin, addressLimit) ??
        ('problem' in read ? read.problem : undefined),
      username: neededTextProblem(username, nameLimit),
      password: neededTextProblem(password, signInTokenLimit),
    },
  );
}

/**
 * Checks the settings of the desktop sign-in. An address that stays as it was
 * saved may be one that could not be entered now. Unknown fields are dropped.
 */
export function checkSignInSettings(
  value: unknown,
  saved: SSOConfig | null,
): Checked<SSOConfig> {
  const fields = fieldsOf(value);
  // An earlier version could store null for an address that was never set.
  for (const name of signInAddresses) {
    if (fields[name] === null) fields[name] = '';
  }
  const isOn = fields['ssoEnabled'] === true;
  const text = (field: keyof SSOConfig) =>
    (isOn ? neededTextProblem : textProblem)(fields[field], nameLimit);
  const address = (field: (typeof signInAddresses)[number]) => {
    const entered = fields[field];
    if (entered === '') {
      return isOn && field !== 'quizBankApiUrl' ? required : undefined;
    }
    const problem = textProblem(entered, addressLimit);
    if (problem || entered === saved?.[field]) return problem;
    const read = readServerAddress(String(entered));
    return 'problem' in read ? read.problem : undefined;
  };
  return answer(
    {
      ssoEnabled: isOn,
      keycloakUrl: String(fields['keycloakUrl']).trim(),
      redirectUrl: String(fields['redirectUrl']).trim(),
      rangeRestApiUrl: String(fields['rangeRestApiUrl']).trim(),
      quizBankApiUrl: String(fields['quizBankApiUrl']).trim(),
      keycloakRealm: String(fields['keycloakRealm']).trim(),
      keycloakClientId: String(fields['keycloakClientId']).trim(),
      keycloakScope: String(fields['keycloakScope']).trim(),
    },
    {
      ssoEnabled:
        typeof fields['ssoEnabled'] === 'boolean'
          ? undefined
          : 'Must be true or false.',
      keycloakUrl: address('keycloakUrl'),
      redirectUrl: address('redirectUrl'),
      rangeRestApiUrl: address('rangeRestApiUrl'),
      quizBankApiUrl: address('quizBankApiUrl'),
      keycloakRealm: text('keycloakRealm'),
      keycloakClientId: text('keycloakClientId'),
      keycloakScope: text('keycloakScope'),
    },
  );
}
