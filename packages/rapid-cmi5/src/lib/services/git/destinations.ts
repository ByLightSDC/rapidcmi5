import { hasCredentials, serverOfRemote } from '@rapid-cmi5/cmi5-build-common';
import type { RemoteAction, RemoteTarget } from './pullRules';

/** Where a pull or a push goes, for the author and to compare two of them. */
export interface Destination {
  id: string;
  /** The server that is shown, unless its address may hold a password. */
  server?: string;
  /** The proxy that every request goes through, as it is shown. */
  proxy?: string;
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

/** Returns the server of an address that can be shown to the author. */
function shownServer(address: string): string | undefined {
  const server = serverOfRemote(address);
  if (server) return server;
  if (!/^https?:\/\//i.test(address) || hasCredentials(address))
    return undefined;
  try {
    return new URL(address).origin;
  } catch {
    // An address that cannot be read names no server.
    return undefined;
  }
}

/** Describes a target. A project without a remote goes nowhere. */
export function describeTarget(target: RemoteTarget | undefined): Destination {
  if (!target) return { id: '' };
  const { url, proxy } = target;
  const direct = { id: destinationOf(url), server: shownServer(url) };
  return proxy
    ? {
        ...direct,
        id: `${direct.id} through ${proxy}`,
        proxy: shownServer(proxy) ?? 'of its Git settings',
      }
    : direct;
}

/** Says where a project goes. The author reads it before entering a sign-in. */
export function destinationText(
  { server, proxy }: Destination,
  action: RemoteAction,
  isChange = false,
): string {
  const place =
    server ??
    (isChange ? 'another address' : 'an address that cannot be shown here');
  const route = proxy
    ? ` through the proxy ${proxy}, which also receives the sign-in`
    : '';
  const verb = action === 'pull' ? 'pulls from' : 'pushes to';
  return `This project ${isChange ? 'now ' : ''}${verb} ${place}${route}.`;
}
