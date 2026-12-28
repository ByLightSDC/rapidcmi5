import {
  checkSignInSettings,
  type GitUserConfig,
  type Problems,
  type SSOConfig,
} from '@rapid-cmi5/cmi5-build-common';

export const emptyAuthor: GitUserConfig = { authorName: '', authorEmail: '' };

export const emptySignIn: SSOConfig = {
  ssoEnabled: false,
  keycloakUrl: '',
  redirectUrl: '',
  rangeRestApiUrl: '',
  keycloakRealm: '',
  keycloakClientId: '',
  keycloakScope: '',
  quizBankApiUrl: '',
};

/** The names of the sign-in fields as the author sees them, in their order. */
export const signInLabels: Record<keyof SSOConfig, string> = {
  ssoEnabled: 'Enable SSO',
  keycloakUrl: 'Keycloak URL',
  redirectUrl: 'Redirect URL',
  rangeRestApiUrl: 'Range REST API URL',
  keycloakRealm: 'Realm',
  keycloakClientId: 'Client ID',
  keycloakScope: 'Scope',
  quizBankApiUrl: 'Quiz Bank API URL',
};

const isSignInField = (name: string): name is keyof SSOConfig =>
  Object.keys(signInLabels).includes(name);

const signInFields = Object.keys(signInLabels).filter(isSignInField);

/** A file of sign-in settings is far smaller than this. */
export const largestImport = 64 * 1024;

export type SignInImport =
  | {
      values: Partial<SSOConfig>;
      /** The names in the file that are not sign-in fields. */
      unknown: string[];
    }
  | { problem: string; fields: Problems<SSOConfig> };

/**
 * Reads a file of sign-in settings. One field that cannot be used refuses the
 * whole file, so that no mix of two settings is left in the form. An address
 * that is saved already is accepted as it is.
 */
export function readSignInFile(
  text: string,
  saved: SSOConfig | null,
): SignInImport {
  const refuse = (problem: string, fields: Problems<SSOConfig> = {}) => ({
    problem,
    fields,
  });
  if (text.length > largestImport) {
    return refuse('The file is too large for sign-in settings.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return refuse(`The file is not valid JSON${placeOf(error, text)}.`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return refuse('The file must hold one JSON object with the settings.');
  }
  const names = Object.keys(parsed);
  const given = names.filter(isSignInField);
  if (!given.length) {
    return refuse('The file holds none of the sign-in settings.');
  }

  // An empty field is fine here and is asked for by Apply while SSO is on, so
  // the switch is left out of this check.
  const { ssoEnabled = false, ...fields } = { ...emptySignIn, ...parsed };
  const checked = checkSignInSettings({ ...fields, ssoEnabled: false }, saved);
  const problems = 'problems' in checked ? { ...checked.problems } : {};
  if (typeof ssoEnabled !== 'boolean') {
    problems.ssoEnabled = 'Must be true or false.';
  }
  const refused = signInFields.filter((name) => problems[name]);
  if (refused.length) {
    const reasons = refused.map(
      (name) => `${signInLabels[name]}: ${problems[name]}`,
    );
    return refuse(`Nothing was imported. ${reasons.join(' ')}`, problems);
  }
  const read: SSOConfig = {
    ...('value' in checked ? checked.value : emptySignIn),
    ssoEnabled: ssoEnabled === true,
  };
  return {
    values: Object.fromEntries(given.map((name) => [name, read[name]])),
    unknown: names.filter((name) => !isSignInField(name)),
  };
}

/** The line of a mistake in the file, where the browser names a position. */
function placeOf(error: unknown, text: string): string {
  const position =
    error instanceof SyntaxError && /position (\d+)/.exec(error.message)?.[1];
  return position
    ? `. See line ${text.slice(0, Number(position)).split('\n').length}`
    : '';
}

export interface ChangedAddress {
  label: string;
  from: string;
  to: string;
}

/** Lists the addresses that an Apply would change. */
export function changedAddresses(
  next: SSOConfig,
  saved: SSOConfig,
): ChangedAddress[] {
  return signInFields
    .filter((name) => name.endsWith('Url') && next[name] !== saved[name])
    .map((name) => ({
      label: signInLabels[name],
      from: String(saved[name]),
      to: String(next[name]),
    }));
}

/** The reason of a failure, without the words that the desktop bridge puts first. */
export function reasonOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(
    /^Error invoking remote method '[^']*': (?:\w*Error: )?/,
    '',
  );
}
