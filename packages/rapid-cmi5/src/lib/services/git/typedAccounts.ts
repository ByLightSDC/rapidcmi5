import { serverOfRemote, type GitAccount } from '@rapid-cmi5/cmi5-build-common';

/** The sign-in fields that the Git dialogs share. */
export type TypedSignIn = { repoUsername?: string; repoPassword?: string };

interface TypedAccount {
  account: GitAccount;
  /** The saved sign-in it was typed over. A later change in Settings wins. */
  saved?: GitAccount;
}

/** Held in memory only and by server, so closing the app forgets them too. */
const typedAccounts = new Map<string, TypedAccount>();

/** Counts how often all were forgotten, so that a late answer keeps nothing. */
let timesForgotten = 0;

const isSame = (a: GitAccount | undefined, b: GitAccount | undefined) =>
  a?.username === b?.username && a?.password === b?.password;

/** Forgets every typed sign-in, for a sign-out and for Clear Data. */
export function forgetTypedAccounts() {
  typedAccounts.clear();
  timesForgotten += 1;
}

export const hasTypedAccounts = () => typedAccounts.size > 0;

/** Returns the sign-in that was typed for a server while this one was saved. */
export function typedAccountFor(origin: string, saved?: GitAccount) {
  const typed = typedAccounts.get(origin);
  return typed && isSame(typed.saved, saved) ? typed.account : undefined;
}

/**
 * Call this before a Git action with the sign-in of its dialog. The answer
 * keeps that sign-in for the server of the remote, and is for an action that
 * worked. It keeps nothing when all were forgotten in between.
 */
export function holdTypedAccount(
  { repoUsername: username = '', repoPassword: password = '' }: TypedSignIn,
  accounts: GitAccount[] = [],
) {
  const startedAt = timesForgotten;
  return (remoteUrl: string | undefined) => {
    const origin = remoteUrl && serverOfRemote(remoteUrl);
    if (!origin || !password || startedAt !== timesForgotten) return;
    const account = { origin, username, password };
    const saved = accounts.find((one) => one.origin === origin);
    if (isSame(account, saved)) typedAccounts.delete(origin);
    else typedAccounts.set(origin, { account, saved });
  };
}
