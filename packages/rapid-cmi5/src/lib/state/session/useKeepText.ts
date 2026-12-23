import { useToaster } from '@rapid-cmi5/ui';

import { errorMessage } from '../../services/git/gitErrors';
import {
  copyOpenText,
  downloadTexts,
} from '../../services/storage/unsavedText';

/** Lets an author keep text that can no longer be saved in the project. */
export function useKeepText() {
  const displayToaster = useToaster();

  const report = (work: Promise<void>, done: string, failed: string) =>
    work.then(
      () => displayToaster({ message: done, severity: 'success' }),
      (error) =>
        displayToaster({
          message: `${failed} ${errorMessage(error)}`,
          severity: 'error',
          autoHideDuration: 10000,
        }),
    );

  return {
    copyText: () =>
      report(copyOpenText(), 'Text copied.', 'The text was not copied.'),
    downloadText: () =>
      report(
        downloadTexts(),
        'Text downloaded.',
        'The text was not downloaded.',
      ),
  };
}
