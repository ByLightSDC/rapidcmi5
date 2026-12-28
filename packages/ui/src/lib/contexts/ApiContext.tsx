import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type ApiFetcher, tsRestFetchApi } from '@ts-rest/core';
import { initTsrReactQuery } from '@ts-rest/react-query/v5';
import {
  codeRunnerContract,
  quizBankContract,
  scenarioContract,
} from '@rapid-cmi5/cmi5-build-common';
import { electronFetchApi } from './electronFetcher';
import { personOf } from './tokenPerson';

const queryClient = new QueryClient();

type RangeClient = ReturnType<
  typeof initTsrReactQuery<typeof scenarioContract, { baseUrl: string }>
>;
type QuizBankClient = ReturnType<
  typeof initTsrReactQuery<typeof quizBankContract, { baseUrl: string }>
>;
type CodeRunnerClient = ReturnType<
  typeof initTsrReactQuery<typeof codeRunnerContract, { baseUrl: string }>
>;

type ClientWithStatus<T> = {
  enabled: boolean;
  client: T;
  /** Belongs in the key of each cached answer, so that no other session reads it. */
  session: number;
};

type ApiClients = {
  rangeClient: ClientWithStatus<RangeClient>;
  quizBankClient: ClientWithStatus<QuizBankClient>;
  codeRunnerClient: ClientWithStatus<CodeRunnerClient>;
};

type Addresses = {
  rangeUrl?: string;
  quizBankUrl?: string;
  codeRunnerUrl?: string;
};

/**
 * One person at one set of addresses. A renewed token keeps the session. The
 * clients of a session know only its own token, so work that is still running
 * when somebody else signs in never acts for that person.
 */
type Session = Addresses & {
  id: number;
  person: string | undefined;
  /** The newest header of this session. It has none after the person has left. */
  access: { authorization?: string };
};

let sessionCount = 0;

/** The cache outlives the providers, so a number is never used twice. */
const startSession = (session: Omit<Session, 'id'>): Session => ({
  ...session,
  id: ++sessionCount,
});

const makeClients = (
  { id: session, access, rangeUrl, quizBankUrl, codeRunnerUrl }: Session,
  fetcher: ApiFetcher,
): ApiClients => {
  // The header is read when a request is sent, not when the client is made.
  const api: ApiFetcher = (request) =>
    fetcher({
      ...request,
      headers: {
        ...(access.authorization && { authorization: access.authorization }),
        ...request.headers,
      },
    });

  return {
    rangeClient: {
      enabled: Boolean(rangeUrl),
      client: initTsrReactQuery(scenarioContract, {
        baseUrl: rangeUrl ?? '',
        api,
      }),
      session,
    },
    quizBankClient: {
      enabled: Boolean(quizBankUrl),
      client: initTsrReactQuery(quizBankContract, {
        baseUrl: quizBankUrl ?? '',
        api,
      }),
      session,
    },
    codeRunnerClient: {
      enabled: Boolean(codeRunnerUrl),
      client: initTsrReactQuery(codeRunnerContract, {
        baseUrl: codeRunnerUrl ?? '',
        api,
      }),
      session,
    },
  };
};

const ApiContext = createContext<ApiClients>(
  makeClients(startSession({ person: undefined, access: {} }), tsRestFetchApi),
);

export const useRangeClient = () => useContext(ApiContext).rangeClient;
export const useQuizBankClient = () => useContext(ApiContext).quizBankClient;
export const useCodeRunnerClient = () =>
  useContext(ApiContext).codeRunnerClient;

/**
 * Gives the screens below it the clients of the services. The screens stay
 * mounted when the token, the person or an address changes, because an open
 * slide or lesson can hold work that is not saved.
 */
export function ApiProviders({
  children,
  token,
  cmi5Enabled = false,
  isElectron = false,
  rangeUrl,
  quizBankUrl,
  codeRunnerUrl,
}: {
  children: React.ReactNode;
  token?: string;
  cmi5Enabled?: boolean;
  isElectron?: boolean;
} & Addresses) {
  const person = personOf(token);
  const authorization = token
    ? `${cmi5Enabled ? 'Basic' : 'Bearer'} ${token}`
    : undefined;

  const [session, setSession] = useState(() =>
    startSession({
      person,
      rangeUrl,
      quizBankUrl,
      codeRunnerUrl,
      access: { authorization },
    }),
  );
  if (
    session.person !== person ||
    session.rangeUrl !== rangeUrl ||
    session.quizBankUrl !== quizBankUrl ||
    session.codeRunnerUrl !== codeRunnerUrl
  ) {
    // React renders again with the new session before it shows anything.
    setSession(
      startSession({
        person,
        rangeUrl,
        quizBankUrl,
        codeRunnerUrl,
        access: { authorization },
      }),
    );
  }

  // The sessions of the person who is signed in, one for each set of addresses.
  const open = useRef<Session[]>([]);
  useLayoutEffect(() => {
    if (open.current.some((earlier) => earlier.person !== session.person)) {
      for (const { access } of open.current) access.authorization = undefined;
      open.current = [];
    }
    if (!open.current.includes(session)) open.current.push(session);
    // An address that was replaced never receives a newer token.
    session.access.authorization = authorization;
  }, [session, authorization]);

  const clients = useMemo(
    () => makeClients(session, isElectron ? electronFetchApi : tsRestFetchApi),
    [session, isElectron],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ApiContext.Provider value={clients}>{children}</ApiContext.Provider>
    </QueryClientProvider>
  );
}
