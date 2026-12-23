import { EMAIL_BASE } from '@rapid-cmi5/ui';
import { NewProjectPlace, optionalNameProblem } from './newProjectForm';
import { projectFolderName, projectNameProblem } from './projectName';
import { branchProblem, checkRemoteUrl } from './remoteUrl';

/** A sign-in that belongs to one server. */
export interface SavedSignIn {
  origin: string;
  user: string;
  password: string;
}

/** The sign-in of a request. Its origin is the only server that may receive it. */
export interface CloneSignIn extends SavedSignIn {
  remember: boolean;
}

export interface CloneRequest {
  url: string;
  /** The folder name, which is the name of the project everywhere else. */
  name: string;
  place: NewProjectPlace;
  /** True when the folder picked for the last try is used again without asking. */
  usePickedFolder: boolean;
  /** Left out for the default branch of the remote. */
  branch?: string;
  /** Left out when the server has not asked for one. */
  signIn?: CloneSignIn;
  /** Left out when both are empty. One of them can be empty until the first commit. */
  author?: { name: string; email: string; remember: boolean };
  shallow: boolean;
}

/** What the form holds while the author edits it. */
export interface CloneValues {
  url: string;
  name: string;
  place: NewProjectPlace;
  branch: string;
  /**
   * What the author typed as a sign-in, and the server it was typed for once
   * that is known. Without it the form shows the saved sign-in of the server.
   */
  typedSignIn?: { origin?: string; user: string; password: string };
  rememberSignIn: boolean;
  authorName: string;
  authorEmail: string;
  rememberAuthor: boolean;
  shallow: boolean;
}

/** The fields that can carry a message, in the order they are shown. */
export const cloneFields = [
  'url',
  'name',
  'place',
  'branch',
  'signInUser',
  'signInPassword',
  'authorName',
  'authorEmail',
] as const;

export type CloneField = (typeof cloneFields)[number];
export type CloneProblems = Partial<Record<CloneField, string>>;

export function isAdvancedField(field: CloneField): boolean {
  return field !== 'url' && field !== 'name' && field !== 'place';
}

/** What the form needs to know from outside to check its values. */
export interface CloneChecks {
  /** Names of shortcuts, browser projects and existing project folders. */
  takenNames: readonly string[];
  savedSignIns: readonly SavedSignIn[];
  /** Refuses an empty author while the first commit does not ask for one yet. */
  requireCommitAuthor: boolean;
  /** The server that asked for a sign-in, once one did. */
  signInAskedBy?: string;
}

/** Returns the server of a usable URL, and undefined for any other text. */
export function originOf(url: string): string | undefined {
  const check = checkRemoteUrl(url);
  return 'origin' in check ? check.origin : undefined;
}

/** Returns the sign-in that the form shows, typed or saved for this server. */
export function shownSignIn(
  { url, typedSignIn }: CloneValues,
  savedSignIns: readonly SavedSignIn[],
): { user: string; password: string } {
  const origin = originOf(url);
  return (
    typedSignIn ??
    savedSignIns.find((saved) => saved.origin === origin) ?? {
      user: '',
      password: '',
    }
  );
}

/** Returns the values after the author changed a part of the sign-in. */
export function withSignIn(
  values: CloneValues,
  savedSignIns: readonly SavedSignIn[],
  changed: { user?: string; password?: string },
): CloneValues {
  const { user, password } = shownSignIn(values, savedSignIns);
  const origin = originOf(values.url) ?? values.typedSignIn?.origin;
  return { ...values, typedSignIn: { origin, user, password, ...changed } };
}

/**
 * Returns the values with another URL. A token typed for one server never moves
 * on to another one, and a URL that is being corrected does not lose it.
 */
export function withUrl(values: CloneValues, url: string): CloneValues {
  const origin = originOf(url);
  const typed = values.typedSignIn;
  if (!typed || !origin) return { ...values, url };
  const hasMoved = typed.origin !== undefined && typed.origin !== origin;
  const password = hasMoved ? '' : typed.password;
  return {
    ...values,
    url,
    // An empty sign-in was not typed for this server, so a saved one may show.
    typedSignIn:
      hasMoved && !typed.user
        ? undefined
        : { origin, user: typed.user, password },
  };
}

/** Tells whether a typed sign-in is complete and belongs to a known server. */
export function canRememberSignIn({ url, typedSignIn }: CloneValues): boolean {
  return Boolean(
    originOf(url) && typedSignIn?.user.trim() && typedSignIn.password,
  );
}

export function canRememberAuthor(values: CloneValues): boolean {
  return Boolean(values.authorName.trim() && values.authorEmail.trim());
}

/** Takes back a consent whose author or sign-in is no longer complete. */
export function withoutStaleConsent(values: CloneValues): CloneValues {
  return {
    ...values,
    rememberSignIn: values.rememberSignIn && canRememberSignIn(values),
    rememberAuthor: values.rememberAuthor && canRememberAuthor(values),
  };
}

function urlProblem(url: string): string | undefined {
  if (!url.trim()) return 'Enter the URL of the repository.';
  const check = checkRemoteUrl(url);
  return 'problem' in check ? check.problem : undefined;
}

function emailProblem(email: string): string | undefined {
  return !email || EMAIL_BASE.regex.test(email)
    ? undefined
    : 'Enter an email address such as name@example.com.';
}

/** Returns every message the form has to show for these values. */
export function cloneProblems(
  values: CloneValues,
  checks: CloneChecks,
): CloneProblems {
  const shown = shownSignIn(values, checks.savedSignIns);
  const user = shown.user.trim();
  const isAsked =
    checks.signInAskedBy !== undefined &&
    checks.signInAskedBy === originOf(values.url);
  const branch = values.branch.trim();
  const authorName = values.authorName.trim();
  const authorEmail = values.authorEmail.trim();
  const { requireCommitAuthor } = checks;
  const all: CloneProblems = {
    url: urlProblem(values.url),
    name: projectNameProblem(values.name, checks.takenNames),
    branch: branch ? branchProblem(branch) : undefined,
    signInUser:
      !user && (shown.password || isAsked) ? 'Enter a user name.' : undefined,
    signInPassword:
      !shown.password && (user || isAsked)
        ? 'Enter a personal access token.'
        : undefined,
    authorName:
      requireCommitAuthor && !authorName
        ? 'Enter your name.'
        : optionalNameProblem(authorName),
    authorEmail:
      requireCommitAuthor && !authorEmail
        ? 'Enter your email.'
        : emailProblem(authorEmail),
  };
  return Object.fromEntries(
    Object.entries(all).filter(([, message]) => message !== undefined),
  );
}

/** Returns the sign-in for the server of the URL, when the form shows one. */
export function requestSignIn(
  values: CloneValues,
  savedSignIns: readonly SavedSignIn[],
): CloneSignIn | undefined {
  const origin = originOf(values.url);
  const shown = shownSignIn(values, savedSignIns);
  const user = shown.user.trim();
  return origin && user && shown.password
    ? {
        origin,
        user,
        password: shown.password,
        remember: withoutStaleConsent(values).rememberSignIn,
      }
    : undefined;
}

/** Builds the request, or nothing when the URL cannot be used. */
export function cloneRequest(
  values: CloneValues,
  savedSignIns: readonly SavedSignIn[],
  usePickedFolder: boolean,
): CloneRequest | undefined {
  const check = checkRemoteUrl(values.url);
  if (!('origin' in check)) return undefined;
  const name = values.authorName.trim();
  const email = values.authorEmail.trim();
  return {
    url: check.url,
    name: projectFolderName(values.name),
    place: values.place,
    usePickedFolder,
    branch: values.branch.trim() || undefined,
    signIn: requestSignIn(values, savedSignIns),
    author:
      name || email
        ? {
            name,
            email,
            remember: withoutStaleConsent(values).rememberAuthor,
          }
        : undefined,
    shallow: values.shallow,
  };
}
