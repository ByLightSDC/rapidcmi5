import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { serverOfRemote, type GitAccount } from '@rapid-cmi5/cmi5-build-common';
import { debugLogError } from '@rapid-cmi5/ui';
import { withTimeout } from '../storage/withTimeout';
import {
  describeTarget,
  destinationOf,
  destinationText,
  type Destination,
} from './destinations';
import { DestinationChangeError } from './gitErrors';
import type { RemoteAction, RemoteTarget } from './pullRules';
import { remoteReadTimeout } from './remoteTargets';
import {
  keepTypedName,
  typedAccountFor,
  typedAccountOrigins,
  type TypedSignIn,
} from './typedAccounts';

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

/** Returns the sign-in for each server that has one, for a URL still to come. */
export function accountsForRemotes(accounts: GitAccount[] = []): GitAccount[] {
  const saved = accounts.map(({ origin }) => origin);
  return [...new Set([...saved, ...typedAccountOrigins()])].flatMap(
    (origin) => accountForRemote(accounts, origin) ?? [],
  );
}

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
  destination?: Destination;
}

/**
 * Finds where a pull or a push of the open project goes, and the sign-in for
 * it, each time a dialog needs them. The dialog waits until ready, so that
 * nothing changes under the author's hands. No sign-in is filled in for a
 * project behind a proxy, which would receive it too.
 */
export function useAccountOfProject(
  action: RemoteAction | undefined,
  accounts: GitAccount[] | undefined,
  readTarget: (action: RemoteAction) => Promise<RemoteTarget | undefined>,
): AccountOfProject & { ready: boolean } {
  const [found, setFound] = useState<
    AccountOfProject & { action: RemoteAction }
  >();
  // An open dialog keeps what it was opened with.
  const latest = useRef({ accounts, readTarget });
  useLayoutEffect(() => {
    latest.current = { accounts, readTarget };
  });

  useEffect(() => {
    if (!action) return;
    let isOpen = true;
    const { accounts, readTarget } = latest.current;
    const show = (result: AccountOfProject) => {
      if (isOpen) setFound({ action, ...result });
    };
    withTimeout(
      'reading the remote',
      readTarget(action),
      remoteReadTimeout,
    ).then(
      (target) =>
        show({
          account: target?.proxy
            ? undefined
            : accountForRemote(accounts, target?.url),
          destination: describeTarget(target),
        }),
      (error: unknown) => {
        // The author can still save, so the dialog opens. A sign-in that is
        // typed there is not sent before the author knows where it goes.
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
 * was asked for the sign-in. When it goes elsewhere now, or that was not known,
 * the sign-in is taken out, and what the author enters then is for the new
 * destination. After another failure the name stays and a typed token is taken
 * out. The dialog shows the notice, which names the server and a proxy
 * on the way, and which is empty while the project goes nowhere that is known.
 */
export function useDestination(
  action: RemoteAction,
  opened: Destination | undefined,
  filledIn: TypedSignIn,
) {
  const form = useRef<UseFormReturn>();
  const [changed, setChanged] = useState<Destination>();
  const destination = changed ?? opened;
  return {
    form,
    destinationNotice: destination?.id
      ? destinationText(destination, action)
      : '',
    runWithDestination: async (
      run: (destinationId?: string) => Promise<void>,
    ) => {
      try {
        await run(destination?.id);
      } catch (error) {
        if (error instanceof DestinationChangeError) {
          setChanged(error.destination);
          form.current?.setValue('repoUsername', '');
          form.current?.setValue('repoPassword', '');
        } else if (form.current) {
          const name: string = form.current.getValues('repoUsername') ?? '';
          const isFilledIn = name === (filledIn.repoUsername ?? '');
          form.current.setValue(
            'repoPassword',
            isFilledIn ? (filledIn.repoPassword ?? '') : '',
          );
          if (destination?.id) keepTypedName(destination.id, name);
        }
        throw error;
      }
    },
  };
}
