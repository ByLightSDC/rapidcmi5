import { formatRelativeTime } from '@rapid-cmi5/ui';
import { dateText, dateTimeText } from '../../shared/dateText';
import type {
  CreatedParts,
  Destination,
  HostError,
  LastBackup,
  RecentEntry,
  StorageHealth,
} from './projectHost';

/** What a row shows. The tutorial that was never opened has no reference yet. */
export type ProjectFacts = Omit<RecentEntry, 'ref'>;

/** Reads a stored time. A missing or broken time gives nothing instead of an invalid date. */
function validDate(iso: string | undefined): Date | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Writes a time the way it reads after a word, such as "Opened yesterday". */
function relativeTime(date: Date): string {
  const text = formatRelativeTime(date.toISOString());
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export interface TimeText {
  text: string;
  /** The date and time in full. */
  full: string;
}

/** Gives "Opened 2 hours ago" with the full time, or nothing when the time is unknown. */
export function timeText(
  verb: string,
  iso: string | undefined,
): TimeText | undefined {
  const date = validDate(iso);
  return (
    date && {
      text: `${verb} ${relativeTime(date)}`,
      full: `${verb} ${dateTimeText(date)}`,
    }
  );
}

export function chipText(entry: ProjectFacts): string {
  const { destination } = entry;
  switch (destination.kind) {
    case 'browser':
      return 'Kept only in this browser';
    case 'folder':
      return entry.access === 'needs-permission'
        ? 'Folder · needs permission'
        : `Folder · ${destination.folderName}`;
    case 'desktop':
      return `On this computer · ${destination.folderName}`;
  }
}

/** Says what deletes a project that only this browser has. */
export function clearingText(sitesExpire: boolean): string {
  return (
    'Clearing site data deletes it.' +
    (sitesExpire
      ? ' Safari also deletes it after seven days of use without a visit here.'
      : '')
  );
}

/**
 * Says what the destination means for the author.
 * @param sitesExpire Whether this browser deletes the data of sites that are not visited.
 */
export function destinationSentence(
  destination: Destination,
  sitesExpire = false,
): string {
  switch (destination.kind) {
    case 'browser':
      return `Kept only in this browser. ${clearingText(sitesExpire)}`;
    case 'folder':
      return 'Saved to the folder you chose. The browser asks for permission again in a new session.';
    case 'desktop':
      return `Saved in your RapidCMI5 folder as ${destination.folderName}.`;
  }
}

/** A browser does not confirm a download, so only the desktop app says "saved". */
const backupVerbs: Record<LastBackup['how'], string> = {
  requested: 'Backup requested',
  saved: 'Backup saved',
  pushed: 'Pushed',
};

export function backupText(backup: LastBackup | undefined): TimeText {
  const known = backup && timeText(backupVerbs[backup.how], backup.at);
  return known ?? { text: 'No backup yet', full: 'No backup yet' };
}

/**
 * Shows a remote without anything that could sign in to it. The host already
 * removes credentials. This second check keeps one that slipped through off the
 * screen and out of the search.
 */
export function remoteText(remoteUrl: string | undefined): string | undefined {
  if (!remoteUrl) return undefined;
  // The whole text is one address. A password that was not encoded may hold
  // any character, so everything up to the last "@" goes.
  const address = remoteUrl.replace(/\/\/[\s\S]*@/, '//');
  try {
    const url = new URL(address);
    if (url.host) return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    // An address such as git@host:path is no URL and is handled below. A broken
    // URL without a host after its user is not shown at all.
    if (address === remoteUrl && address.includes('://')) return undefined;
  }
  return address.replace(/^.*@/, '').replace(/[?#].*$/, '');
}

const urlStart = /[a-z][a-z\d+.-]*:\/\//i;

/** Another URL in the sentence. Without the space it could be part of a password. */
const nextUrl = /\s["'(<]*[a-z][a-z\d+.-]*:\/\//i;

/** A colon right after the first name, or one that no space follows, may start a password. */
const passwordStart = /^[^\s/"']*:|:\S/;

/** A name with a dot or a port, "localhost" or an IPv6 address. */
const hostStart = /^(?:[^\s/?#@:]*(?:\.\w|:\d)|localhost\b|\[)/i;

/**
 * Measures the user and password at the start of the text that follows "//".
 * They may hold any character, also a space or an "@". When an "@" could end
 * a password or belong to an email address, it counts as the end of a password.
 */
function userLength(text: string): number {
  let length = 0;
  for (const { index } of text.matchAll(/@/g)) {
    const part = text.slice(length, index);
    const isSentence =
      /\s/.test(part) &&
      (length === 0
        ? !passwordStart.test(part.split(nextUrl)[0])
        : hostStart.test(part));
    if (isSentence) break;
    length = index + 1;
  }
  return length;
}

/** Removes the user and password of every URL in a sentence. */
function withoutUsers(text: string): string {
  let shown = '';
  let rest = text;
  for (let url = urlStart.exec(rest); url; url = urlStart.exec(rest)) {
    const start = url.index + url[0].length;
    shown += rest.slice(0, start);
    rest = rest.slice(start);
    rest = rest.slice(userLength(rest));
  }
  return shown + rest;
}

/** Shows a URL without its user, query and hash. A broken URL is not shown. */
function urlText(address: string): string {
  try {
    const { protocol, host, pathname } = new URL(address);
    return `${protocol}//${host}${pathname}`;
  } catch {
    return 'an address';
  }
}

/**
 * Takes what could sign in to a remote out of the words of a host, also when it
 * stands before an "@" without a URL. An email address has no colon and stays.
 */
export function safeText(text: string): string {
  return withoutUsers(text)
    .replace(/[^\s:"'(<]*:\S*@/g, '')
    .replace(/[a-z][a-z\d+.-]*:\/\/\S*[^\s"'),.;:]/gi, urlText);
}

export function folderOf(destination: Destination): string | undefined {
  return destination.kind === 'browser' ? undefined : destination.folderName;
}

/** The facts that tell two projects of the same name apart. A web folder shows no path. */
export function sameNameContext(entry: ProjectFacts): string[] {
  const facts = [
    remoteText(entry.remoteUrl),
    timeText('Created', entry.createdAt)?.full,
    timeText('Added', entry.addedAt)?.full,
  ];
  return facts.filter((fact) => fact !== undefined);
}

/** Says when another program last held a folder, in full, since the author compares it with a clock. */
export function holderText({
  host,
  lastSeen,
}: {
  host: string;
  lastSeen: string;
}): string {
  const seen = validDate(lastSeen);
  return `This folder is open in RapidCMI5 on ${host}${
    seen ? `, last seen ${dateTimeText(seen)}` : ''
  }`;
}

function withDetail(text: string, detail: string | undefined): string {
  return detail ? `${text}: ${safeText(detail)}` : `${text}.`;
}

/** Says why a project cannot be opened now. A project that can be opened gives nothing. */
export function accessText(entry: ProjectFacts): string | undefined {
  const inBrowser = entry.destination.kind === 'browser';
  switch (entry.access) {
    case 'ready':
    case 'needs-permission':
      return undefined;
    case 'denied':
      return 'Permission denied. RapidCMI5 may not read this folder until you allow it.';
    case 'unavailable':
      return withDetail('This folder is unavailable', entry.accessDetail);
    case 'stalled':
      return 'This project did not answer in time.';
    case 'not-found': {
      const opened = validDate(entry.lastOpened);
      return [
        opened ? `Not found · last opened ${dateText(opened)}.` : 'Not found.',
        'The folder may have been moved, or its drive may not be connected.',
      ].join(' ');
    }
    case 'unreadable':
      return withDetail(`Can't open ${entry.name}`, entry.accessDetail);
    case 'incomplete':
      return `Can't open ${entry.name}: it was never finished.`;
    case 'open-elsewhere':
      return inBrowser
        ? 'Another tab is editing the projects in this browser. This one opens read-only, and Take over lets you edit it here.'
        : 'This folder is open in another RapidCMI5.';
  }
}

/** Words for a failure that belongs to an action and not to a listed project. */
export function actionErrorText(action: string, error: HostError): string {
  const reasons: Record<HostError['reason'], string> = {
    denied: 'permission was denied',
    unavailable: 'it is unavailable',
    stalled: 'it did not answer in time',
    'not-found': 'it was not found',
    unreadable: 'it cannot be read',
    incomplete: 'it was never finished',
    'open-elsewhere': 'it is open in another RapidCMI5',
    other: 'something went wrong',
  };
  return `${action}: ${error.detail ? safeText(error.detail) : reasons[error.reason]}`;
}

/** Says what an unfinished project or a stopped request had already written. */
export function createdText({ name, destination, parts }: CreatedParts) {
  const place =
    destination.kind === 'browser'
      ? 'in this browser'
      : `in the folder ${destination.folderName}`;
  return `${name} ${place} holds ${safeText(parts.join(', '))}.`;
}

export function hostNote(environment: 'browser' | 'desktop'): string {
  return environment === 'desktop'
    ? 'Projects are saved in your RapidCMI5 folder.'
    : 'Projects kept only in this browser stay in this browser. Folder projects stay in the folder you chose.';
}

export function persistenceText({ persisted }: StorageHealth): string {
  return persisted
    ? 'This browser will keep your projects unless you clear site data.'
    : 'This browser may remove your projects when space runs low. Keep a backup or use a folder.';
}
