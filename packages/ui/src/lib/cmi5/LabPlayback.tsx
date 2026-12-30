import type { ReactElement } from 'react';
import Alert from '@mui/material/Alert';
import type { ScenarioContent } from '@rapid-cmi5/cmi5-build-common';

/** Only an explicitly optional, empty individual lab can stand alone. */
export function LabPlayback({
  lab,
  children,
}: {
  lab?: ScenarioContent;
  children: ReactElement;
}) {
  if (
    lab?.name === '' &&
    lab.uuid === '' &&
    lab.moveOnCriteria === 'not-applicable' &&
    !lab.promptClass &&
    !lab.promptClassId &&
    !lab.defaultClassId &&
    !('completionRequired' in lab)
  ) {
    return (
      <Alert severity="info" role="status">
        No lab service is connected.
      </Alert>
    );
  }
  return children;
}
