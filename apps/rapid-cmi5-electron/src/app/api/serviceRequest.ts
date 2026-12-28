import { net } from 'electron';
import { store } from './userSettings/sso';

export interface PageRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface ServiceAnswer {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/**
 * Fails when an address is not on the server of a service in the settings. An
 * address that an earlier version saved counts as it is, also without HTTPS.
 */
function checkSaved({ protocol, origin }: URL) {
  if (!['http:', 'https:'].includes(protocol))
    throw new Error('The app sends requests only to HTTP and HTTPS addresses.');
  const settings = store.get('ssoConfig');
  const isSaved = [settings?.rangeRestApiUrl, settings?.quizBankApiUrl].some(
    (saved) => saved && URL.canParse(saved) && new URL(saved).origin === origin,
  );
  if (!isSaved)
    throw new Error(
      `The app sends requests only to the service addresses in Settings, and ${origin} is not one of them.`,
    );
}

/**
 * Sends a request of the page to one of the services in the settings. The page
 * cannot send it itself, because the services answer only pages of their own.
 */
export async function requestFromService({
  url,
  method,
  headers,
  body,
}: PageRequest): Promise<ServiceAnswer> {
  const address = new URL(url);
  checkSaved(address);
  return new Promise((resolve, reject) => {
    const request = net.request({
      url: address.href,
      method,
      headers,
      credentials: 'include',
      redirect: 'manual',
    });
    // A redirect goes on only when this says so before it returns.
    request.on('redirect', (_status, _method, next) => {
      try {
        checkSaved(new URL(next));
        request.followRedirect();
      } catch (error) {
        reject(error);
        request.abort();
      }
    });
    request.on('error', reject);
    request.on('response', (response) => {
      const parts: Buffer[] = [];
      response.on('data', (part) => parts.push(part));
      response.on('error', reject);
      response.on('aborted', () =>
        reject(new Error('The service stopped in the middle of its answer.')),
      );
      response.on('end', () =>
        resolve({
          status: response.statusCode,
          headers: Object.fromEntries(
            Object.entries(response.headers).map(([name, value]) => [
              name,
              Array.isArray(value) ? value.join(', ') : value,
            ]),
          ),
          body: new TextDecoder().decode(Buffer.concat(parts)),
        }),
      );
    });
    request.end(body);
  });
}
