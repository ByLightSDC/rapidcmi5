import type { AxiosInstance, InternalAxiosRequestConfig } from 'axios';

import { cmi5Instance } from '../session/cmi5';

/** An adapter whose request the browser finishes also after the page has closed. */
async function finish(http: AxiosInstance, config: InternalAxiosRequestConfig) {
  const { url = '', method, data: body } = config;
  const headers = new Headers({ ...config.headers });
  const request = fetch(url, { method, headers, body, keepalive: true });
  // The browser has little room for such requests, and some browsers say so only after
  // `fetch` has returned. The page may stay open, and then the usual request has room.
  const answer = await request.catch(() => null);
  if (!answer) return http.request({ ...config, adapter: undefined });
  const { ok, status, statusText } = answer;
  const response = { config, data: '', status, statusText, headers: {} };
  if (ok) return response;
  throw Object.assign(new Error('Refused by the LMS'), { response });
}

/**
 * Sends what `send` starts at once in a way that goes on after the page has closed.
 * The client takes no settings for one request, so its defaults change meanwhile.
 */
export function keepAlive<T>(send: () => T): T {
  const client: object | null = cmi5Instance.xapi;
  // The bundled client has this method, but its types do not.
  if (!client || !('getAxios' in client)) return send();
  if (typeof client.getAxios !== 'function') return send();

  const { defaults } = client.getAxios();
  const usual = defaults.adapter;
  defaults.adapter = finish.bind(null, client.getAxios());
  try {
    return send();
  } finally {
    defaults.adapter = usual;
  }
}

/** While the page is hidden it may be closing, so its saves have to outlive it. */
export const keepWhenHidden = <T>(send: () => T): T =>
  document.visibilityState === 'hidden' ? keepAlive(send) : send();
