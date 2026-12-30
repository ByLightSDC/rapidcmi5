import {
  DESCRIPTION_BASE,
  EMAIL_BASE,
  NAME_BASE,
  STARTS_WITH_HTTPS_GROUP,
} from '@rapid-cmi5/ui';
import {
  cleanProjectName,
  projectFolderName,
  projectNameProblem,
} from './projectName';
import { withUuid } from '../../shared/courseId';

/** Where a new project is kept. The desktop app has one place, its own folder. */
export type NewProjectPlace = 'folder' | 'browser' | 'desktop';

export interface NewProjectRequest {
  /** The folder name, which is the name of the project everywhere else. */
  name: string;
  place: NewProjectPlace;
  start:
    | { kind: 'blank'; courseId: string; lessonName: string }
    | { kind: 'package'; file: File; courseId: 'archived' | 'new' };
  courseName: string;
  description: string;
  branch: string;
  /** Left out when both are empty. One of them can be empty until the first commit. */
  author?: { name: string; email: string; remember: boolean };
  /** Left out when the project has no remote. */
  remote?: {
    url: string;
    /** The origin is the only server that may receive this sign-in. */
    signIn?: {
      origin: string;
      user: string;
      password: string;
      remember: boolean;
    };
  };
}

/** What the form holds while the author edits it. */
export interface NewProjectValues {
  name: string;
  place: NewProjectPlace;
  start: 'blank' | 'package';
  packageFile: File | undefined;
  courseName: string;
  lessonName: string;
  description: string;
  courseId: string;
  branch: string;
  authorName: string;
  authorEmail: string;
  rememberAuthor: boolean;
  remoteUrl: string;
  remoteUser: string;
  remotePassword: string;
  rememberSignIn: boolean;
}

/** The fields that can carry a message, in the order they are shown. */
export const newProjectFields = [
  'name',
  'courseName',
  'place',
  'packageFile',
  'lessonName',
  'description',
  'courseId',
  'branch',
  'authorName',
  'authorEmail',
  'remoteUrl',
  'remoteUser',
  'remotePassword',
] as const;

export type NewProjectField = (typeof newProjectFields)[number];
export type NewProjectProblems = Partial<Record<NewProjectField, string>>;

export function isAdvancedField(field: NewProjectField): boolean {
  return field !== 'name' && field !== 'courseName' && field !== 'place';
}

/** Checks an optional line of text against the name rules used across the app. */
export function optionalNameProblem(value: string): string | undefined {
  const text = value.trim();
  if (!text) return undefined;
  if (text.length > NAME_BASE.maxCount) {
    return `Use at most ${NAME_BASE.maxCount} characters.`;
  }
  return NAME_BASE.regex.test(text)
    ? undefined
    : 'Use one line of text without tabs.';
}

/** Checks the form of an email address. An empty one is not judged here. */
export function emailProblem(email: string): string | undefined {
  return !email || EMAIL_BASE.regex.test(email)
    ? undefined
    : 'Enter an email address such as name@example.com.';
}

function descriptionProblem(value: string): string | undefined {
  return value.trim().length > DESCRIPTION_BASE.maxCount
    ? `Use at most ${DESCRIPTION_BASE.maxCount} characters.`
    : undefined;
}

function courseIdProblem(value: string): string | undefined {
  const text = value.trim();
  if (!text) return 'Enter a course ID.';
  return STARTS_WITH_HTTPS_GROUP().isValidSync(text)
    ? undefined
    : 'Start with https:// and use only letters, numbers, dots, slashes, hyphens and underscores.';
}

/** What the check of a remote URL found. A usable URL has one origin. */
export type RemoteUrlCheck = { origin: string } | { problem: string };

/** What the form needs to know from outside to check its values. */
export interface NewProjectChecks {
  /** Names of shortcuts, browser projects and existing project folders. */
  takenNames: readonly string[];
  checkRemoteUrl: (url: string) => RemoteUrlCheck;
  /** Returns what is wrong with a branch name, or nothing. */
  branchProblem: (branch: string) => string | undefined;
}

/** Returns the origin of a usable remote URL, and undefined for any other text. */
export function remoteOrigin(
  url: string,
  { checkRemoteUrl }: NewProjectChecks,
): string | undefined {
  const text = url.trim();
  const check = text ? checkRemoteUrl(text) : undefined;
  return check && 'origin' in check ? check.origin : undefined;
}

function remoteUrlProblem(
  values: NewProjectValues,
  { checkRemoteUrl }: NewProjectChecks,
): string | undefined {
  const url = values.remoteUrl.trim();
  if (url) {
    const check = checkRemoteUrl(url);
    return 'problem' in check ? check.problem : undefined;
  }
  return values.remoteUser.trim() || values.remotePassword
    ? 'Enter the URL that this sign-in belongs to.'
    : undefined;
}

/** Returns every message the form has to show for these values. */
export function newProjectProblems(
  values: NewProjectValues,
  checks: NewProjectChecks & {
    /** Refuses an empty author while the first commit does not ask for one yet. */
    requireCommitAuthor?: boolean;
  },
): NewProjectProblems {
  const isBlank = values.start === 'blank';
  const user = values.remoteUser.trim();
  const { remotePassword } = values;
  const authorName = values.authorName.trim();
  const authorEmail = values.authorEmail.trim();
  const { requireCommitAuthor } = checks;
  const all: NewProjectProblems = {
    name: projectNameProblem(values.name, checks.takenNames),
    packageFile:
      isBlank || values.packageFile ? undefined : 'Choose a course package.',
    courseName: optionalNameProblem(values.courseName),
    lessonName: !isBlank
      ? undefined
      : values.lessonName.trim()
        ? optionalNameProblem(values.lessonName)
        : 'Enter a lesson name.',
    description: descriptionProblem(values.description),
    courseId: isBlank ? courseIdProblem(values.courseId) : undefined,
    branch: values.branch.trim()
      ? checks.branchProblem(values.branch.trim())
      : 'Enter a branch name.',
    authorName:
      requireCommitAuthor && !authorName
        ? 'Enter your name.'
        : optionalNameProblem(authorName),
    authorEmail: !requireCommitAuthor
      ? optionalNameProblem(authorEmail)
      : authorEmail
        ? emailProblem(authorEmail)
        : 'Enter your email.',
    remoteUrl: remoteUrlProblem(values, checks),
    remoteUser: remotePassword && !user ? 'Enter a user name.' : undefined,
    remotePassword:
      user && !remotePassword ? 'Enter a personal access token.' : undefined,
  };
  return Object.fromEntries(
    Object.entries(all).filter(([, message]) => message !== undefined),
  );
}

/** Tells whether the author is complete, so that it can be kept for later. */
export function canRememberAuthor(values: NewProjectValues): boolean {
  return Boolean(values.authorName.trim() && values.authorEmail.trim());
}

/** Tells whether the sign-in is complete and belongs to a known server. */
export function canRememberSignIn(
  values: NewProjectValues,
  checks: NewProjectChecks,
): boolean {
  return Boolean(
    remoteOrigin(values.remoteUrl, checks) &&
      values.remoteUser.trim() &&
      values.remotePassword,
  );
}

/**
 * Takes back a consent whose author or sign-in is no longer complete, so it
 * never counts for what the author enters after that.
 */
export function withoutStaleConsent(
  values: NewProjectValues,
  checks: NewProjectChecks,
): NewProjectValues {
  return {
    ...values,
    rememberAuthor: values.rememberAuthor && canRememberAuthor(values),
    rememberSignIn: values.rememberSignIn && canRememberSignIn(values, checks),
  };
}

/** Builds the request from values that have no problems. */
export function newProjectRequest(
  values: NewProjectValues,
  checks: NewProjectChecks,
): NewProjectRequest {
  const author = {
    name: values.authorName.trim(),
    email: values.authorEmail.trim(),
  };
  const { rememberAuthor, rememberSignIn } = withoutStaleConsent(
    values,
    checks,
  );
  const url = values.remoteUrl.trim();
  const origin = remoteOrigin(url, checks);
  const user = values.remoteUser.trim();
  return {
    name: projectFolderName(values.name),
    place: values.place,
    start:
      values.start === 'package' && values.packageFile
        ? { kind: 'package', file: values.packageFile, courseId: 'archived' }
        : {
            kind: 'blank',
            courseId: withUuid(values.courseId.trim()),
            lessonName: values.lessonName.trim(),
          },
    courseName: values.courseName.trim() || cleanProjectName(values.name),
    description: values.description.trim(),
    branch: values.branch.trim(),
    author:
      author.name || author.email
        ? { ...author, remember: rememberAuthor }
        : undefined,
    remote: origin
      ? {
          url,
          signIn: user
            ? {
                origin,
                user,
                password: values.remotePassword,
                remember: rememberSignIn,
              }
            : undefined,
        }
      : undefined,
  };
}
