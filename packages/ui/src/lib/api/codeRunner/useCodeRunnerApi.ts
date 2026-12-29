import { CodeRunnerContent } from '@rapid-cmi5/cmi5-build-common';
import { useCodeRunnerClient } from '../../contexts/ApiContext';
import { languages } from './queryKeys';

export function useCodeRunnerApi() {
  const { enabled, client, session } = useCodeRunnerClient();

  /**
   * Lists the languages and versions the Code Runner service supports.
   * Used to populate language pickers in authoring UIs. The underlying
   * query is gated on `enabled`, so it stays idle when no `codeRunnerUrl`
   * was configured on `ApiProviders`.
   */
  const getLanguages = () => {
    return client.listLanguages.useQuery({
      queryKey: [languages, session],
      enabled,
    });
  };

  /**
   * Compiles and executes a learner submission against the evaluator
   * defined on a code-runner question, and returns the runner's output.
   *
   * The submission and evaluator are concatenated before being sent so the
   * evaluator runs in the same process as the learner code. Throws on a
   * non-200 response, and on one without a result, so callers can distinguish
   * a runner/transport failure from a successful run where `success` is
   * `false` (failed evaluation).
   */
  const executeCode = async (
    submissionStr: string,
    content: CodeRunnerContent,
  ) => {
    const { status, body } = await client.execute.mutate({
      body: {
        submissionContent: `${submissionStr}\n${content.evaluator}`,
        language: content.programmingLanguage,
        languageVersion: content.languageVersion,
      },
    });

    // A server in front of the runner can answer in its place with a page.
    if (status != 200 || typeof body?.success !== 'boolean') {
      throw Error('failed code runner');
    }
    const stdout = body.stdout?.trim() ?? '';
    const stderr = body.stderr?.trim() ?? '';
    const cmpinfo = body.cmpinfo?.trim() ?? '';

    return { stdout, stderr, cmpinfo, success: body.success };
  };
  return {
    getLanguages,
    executeCode,
    isCodeRunnerEnabled: enabled,
  };
}
