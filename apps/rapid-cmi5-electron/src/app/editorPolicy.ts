import type {
  CallbackResponse,
  HeadersReceivedResponse,
  OnHeadersReceivedListenerDetails,
} from 'electron';
import { isEditorFile, isEditorPage } from './editorPage';

const web = 'http: https:';

/**
 * What the editor may load. The page runs no script from another server and no
 * text as code. Authors put pictures, sound, video and frames of any web address
 * into a slide, and the page reads captions and its own copies of project files
 * as data. A mail link in a frame opens the mail program.
 */
const editorPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  `img-src 'self' data: blob: ${web}`,
  `media-src 'self' data: blob: ${web}`,
  `connect-src 'self' data: blob: ${web}`,
  `frame-src ${web} mailto:`,
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

type Load = Pick<
  OnHeadersReceivedListenerDetails,
  'url' | 'resourceType' | 'responseHeaders'
>;
type Listener<Answer> = (
  load: Load,
  answer: (response: Answer) => void,
) => void;

/** The part of the web requests of a session that this needs. */
export interface PageLoads {
  onHeadersReceived(listener: Listener<HeadersReceivedResponse>): void;
  onBeforeRequest(listener: Listener<CallbackResponse>): void;
}

/**
 * Gives the editor's page its content policy. The app sets it here and not in
 * the page, because the web app is built from the same page. Other pages, such
 * as a sign-in or a frame in a slide, keep the rules of their own server.
 */
export function setEditorPolicy(loads: PageLoads, isPackaged: boolean) {
  loads.onHeadersReceived(({ url, resourceType, responseHeaders }, answer) =>
    answer(
      resourceType === 'mainFrame' && isEditorPage(url, isPackaged)
        ? {
            responseHeaders: {
              ...responseHeaders,
              'Content-Security-Policy': [editorPolicy],
            },
          }
        : {},
    ),
  );
  // For a page from the disk every file of the computer counts as its own, so
  // a script tag or an import also has to name a file in the editor's folder.
  loads.onBeforeRequest(({ url, resourceType }, answer) =>
    answer({
      cancel:
        resourceType === 'script' &&
        url.startsWith('file:') &&
        !isEditorFile(url),
    }),
  );
}
