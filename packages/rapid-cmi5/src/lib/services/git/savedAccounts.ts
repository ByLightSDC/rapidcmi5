import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { serverOfRemote, type GitAccount } from '@rapid-cmi5/cmi5-build-common';
import { debugLogError } from '@rapid-cmi5/ui';
import { withTimeout } from '../storage/withTimeout';
import { DestinationChangeError } from './gitErrors';
import type { RemoteTargets } from './remoteTargets';
import { hasTypedAccounts, typedAccountFor } from './typedAccounts';

/** Reading the settings of a project takes this long at most before a dialog opens. */
const targetTimeout = 2_000;

/**
 * Returns the sign-in that may be used for a remote, which is the one typed for
 * the same server since the app started, or else the saved one. Every dialog
 * that fills in a sign-in asks here.
 */
export function accountForRemote(
  accounts: GitAccount[] | undefined,
  remoteUrl: string | undefined,
): GitAccount | undefined {
  const origin = remoteUrl && serverOfRemote(remoteUrl);
  if (!origin) return undefined;
  const saved = accounts?.find((account) => account.origin === origin);
  return typedAccountFor(origin, saved) ?? saved;
}

/**
 * Names where a request to a remote goes, to compare two of them. That is the
 * server, or the whole address when no sign-in is filled in for its server. The
 * "https://" that the Clone form starts with goes nowhere yet.
 */
export const destinationOf = (remoteUrl = ''): string =>
  /^(?:https?:\/\/)?$/i.test(remoteUrl)
    ? ''
    : (serverOfRemote(remoteUrl) ?? remoteUrl);

/**
 * Fills in the saved sign-in while the typed URL names its server. A token
 * belongs to the server that the URL named when it was entered, so it is taken
 * out again when the URL changes to another one. A token that is typed before
 * the URL gets its server when the author leaves the URL, which the returned
 * function has to be told.
 */
export function useAccountOfTypedUrl(
  { watch, getValues, setValue }: UseFormReturn,
  accounts: GitAccount[] | undefined,
): () => void {
  const url: string | undefined = watch('repoRemoteUrl');
  const password: string | undefined = watch('repoPassword');
  const filled = useRef<GitAccount>();
  const entered = useRef<{ password?: string; destination: string }>({
    destination: '',
  });

  useEffect(() => {
    const put = (field: string, value: string) =>
      setValue(field, value, { shouldDirty: true, shouldValidate: true });
    const destination = destinationOf(url);
    if (password !== entered.current.password) {
      entered.current = { password, destination };
    }
    const before = entered.current.destination;
    if (password && before && before !== destination) {
      if (getValues('repoUsername') === filled.current?.username)
        put('repoUsername', '');
      put('repoPassword', '');
    }
    const account = accountForRemote(accounts, url);
    if (account && !getValues('repoUsername') && !getValues('repoPassword')) {
      filled.current = account;
      put('repoUsername', account.username);
      put('repoPassword', account.password);
    }
  }, [accounts, getValues, password, setValue, url]);

  return () => {
    entered.current.destination ||= destinationOf(getValues('repoRemoteUrl'));
  };
}

interface AccountOfProject {
  account?: GitAccount;
  /** Where the action goes, and undefined while that is not known. */
  destination?: string;
}

/**
 * Finds the sign-in for a pull or a push of the open project each time a
 * dialog needs it. The dialog waits until ready, so that nothing changes under
 * the author's hands. Without any sign-in to fill in it opens at once.
 */
export function useAccountOfProject(
  action: keyof RemoteTargets | undefined,
  accounts: GitAccount[] | undefined,
  readTargets: () => Promise<RemoteTargets>,
): AccountOfProject & { ready: boolean } {
  const [found, setFound] = useState<
    AccountOfProject & { action: keyof RemoteTargets }
  >();
  // An open dialog keeps what it was opened with.
  const latest = useRef({ accounts, readTargets });
  useLayoutEffect(() => {
    latest.current = { accounts, readTargets };
  });

  useEffect(() => {
    if (!action) return;
    let isOpen = true;
    const { accounts, readTargets } = latest.current;
    // A dialog that is open already keeps its sign-in and learns only where
    // the action goes.
    const show = (result: AccountOfProject) => {
      if (!isOpen) return;
      setFound((shown) =>
        shown
          ? { ...shown, destination: result.destination }
          : { action, ...result },
      );
    };
    if (!accounts?.length && !hasTypedAccounts()) show({});
    withTimeout('reading the remote', readTargets(), targetTimeout).then(
      ({ [action]: remoteUrl }) =>
        show({
          account: accountForRemote(accounts, remoteUrl),
          destination: destinationOf(remoteUrl),
        }),
      (error: unknown) => {
        // The author can still type a sign-in, so the dialog opens without one.
        debugLogError(`Could not read the remote: ${error}`);
        show({});
      },
    );
    return () => {
      isOpen = false;
      setFound(undefined);
    };
  }, [action]);

  const isFound = !!found && found.action === action;
  return {
    ready: !action || isFound,
    account: isFound ? found.account : undefined,
    destination: isFound ? found.destination : undefined,
  };
}

/**
 * Runs the Git action of a dialog with where the project went when the author
 * was asked for the sign-in. When it goes elsewhere now, the sign-in is taken
 * out, and what the author enters then is for the new destination.
 */
export function useDestination(
  opened: string | undefined,
  clearSignIn: () => void,
) {
  const changed = useRef<string>();
  return async (run: (destination?: string) => Promise<void>) => {
    try {
      await run(changed.current ?? opened);
    } catch (error) {
      if (error instanceof DestinationChangeError) {
        changed.current = error.destination;
        clearSignIn();
      }
      throw error;
    }
  };
}
