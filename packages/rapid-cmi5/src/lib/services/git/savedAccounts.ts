import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { serverOfRemote, type GitAccount } from '@rapid-cmi5/cmi5-build-common';
import { debugLogError } from '@rapid-cmi5/ui';
import { withTimeout } from '../storage/withTimeout';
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
 * Fills in the saved sign-in while the typed URL names its server, and takes it
 * out again when the URL changes to another one. What the author typed stays.
 */
export function useAccountOfTypedUrl(
  { watch, getValues, setValue }: UseFormReturn,
  accounts: GitAccount[] | undefined,
) {
  const url: string | undefined = watch('repoRemoteUrl');
  const filled = useRef<GitAccount>();

  useEffect(() => {
    const put = (field: string, value: string) =>
      setValue(field, value, { shouldDirty: true, shouldValidate: true });
    const account = accountForRemote(accounts, url);
    const before = filled.current;
    if (before && before.origin !== account?.origin) {
      filled.current = undefined;
      if (getValues('repoUsername') === before.username)
        put('repoUsername', '');
      if (getValues('repoPassword') === before.password)
        put('repoPassword', '');
    }
    if (
      account &&
      !filled.current &&
      !getValues('repoUsername') &&
      !getValues('repoPassword')
    ) {
      filled.current = account;
      put('repoUsername', account.username);
      put('repoPassword', account.password);
    }
  }, [accounts, getValues, setValue, url]);
}

/**
 * Finds the sign-in for a pull or a push of the open project each time a
 * dialog needs it. The dialog waits until ready, so that nothing changes under
 * the author's hands.
 */
export function useAccountOfProject(
  action: keyof RemoteTargets | undefined,
  accounts: GitAccount[] | undefined,
  readTargets: () => Promise<RemoteTargets>,
): { ready: boolean; account?: GitAccount } {
  const [found, setFound] = useState<{
    action: keyof RemoteTargets;
    account?: GitAccount;
  }>();
  // An open dialog keeps what it was opened with.
  const latest = useRef({ accounts, readTargets });
  useLayoutEffect(() => {
    latest.current = { accounts, readTargets };
  });

  useEffect(() => {
    if (!action) return;
    let isOpen = true;
    const { accounts, readTargets } = latest.current;
    const show = (remoteUrl?: string) => {
      if (!isOpen) return;
      setFound({ action, account: accountForRemote(accounts, remoteUrl) });
    };
    if (accounts?.length || hasTypedAccounts()) {
      withTimeout('reading the remote', readTargets(), targetTimeout).then(
        (targets) => show(targets[action]),
        (error: unknown) => {
          // The author can still type a sign-in, so the dialog opens without one.
          debugLogError(`Could not read the remote: ${error}`);
          show();
        },
      );
    } else {
      show();
    }
    return () => {
      isOpen = false;
      setFound(undefined);
    };
  }, [action]);

  const isFound = !!found && found.action === action;
  return {
    ready: !action || isFound,
    account: isFound ? found.account : undefined,
  };
}
