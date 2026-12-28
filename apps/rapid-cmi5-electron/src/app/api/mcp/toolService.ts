import type { McpContext } from './context';
import { startMcp } from './main';
import { assistantEnvironment, createPassword } from './toolAccess';
import type { McpEndpoint } from './transport';

/** How long the start of an assistant waits for the tools. */
const WAIT_MS = 15_000;

/** What the author reads when an assistant starts without the tools. */
const PROBLEM =
  'This session runs without the tools of RapidCMI5, because they could not be started. Close this panel and open it again to try once more.';

/** What an assistant is started with, or why it has no tools. */
export type ToolAccess =
  | { tools: 'ready'; url: string; env: Record<string, string> }
  | { tools: 'unavailable'; problem: string };

/** Runs one tool service with one password for as long as the app runs. */
export function createToolService(ctx: McpContext, waitMs = WAIT_MS) {
  const password = createPassword();
  let service: Promise<McpEndpoint> | undefined;

  /** Starts the service, or gives the one that runs. The next call tries again after a failure. */
  const running = () =>
    (service ??= startMcp(ctx, { password }).catch((error) => {
      service = undefined;
      throw error;
    }));

  return {
    /** Waits for the service. The password is given only with the address of this run. */
    async access(): Promise<ToolAccess> {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('The tool service took too long to start.')),
          waitMs,
        );
      });
      try {
        const { url } = await Promise.race([running(), late]);
        return { tools: 'ready', url, env: assistantEnvironment(password) };
      } catch (error) {
        console.error('The tools are not available:', error);
        return { tools: 'unavailable', problem: PROBLEM };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
