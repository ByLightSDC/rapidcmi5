import { Box, Typography } from '@mui/material';
import { Server, Users } from 'lucide-react';
import { SlideActivityType } from '@rapid-cmi5/cmi5-build-common';
import type { ReaderSession } from '@rapid-cmi5/ui';
import { LabCard, LabName } from '@rapid-cmi5/ui/reader';
import {
  labAudience,
  ScenarioDeploymentType,
} from '../../features/scenarios/components/forms/scenarioDeploymentType';

/** The card of a lab before its start. Preview never asks a lab service. */
export const previewLab: ReaderSession['lab'] = ({
  kind,
  content,
  innerSx,
  outerSx,
  outerStyle,
}) => {
  const team = kind === SlideActivityType.CONSOLES;
  const one = content.promptClass
    ? ScenarioDeploymentType.Class
    : ScenarioDeploymentType.Individual;
  const audience = team ? ScenarioDeploymentType.Team : one;
  return (
    <Box sx={outerSx} {...outerStyle}>
      <LabCard
        Icon={team ? Users : Server}
        overline={`Lab · ${labAudience[audience]}`}
        sx={innerSx}
        header={<LabName name={content.name || 'Lab name'} />}
      >
        <Typography>Labs start in the LMS.</Typography>
      </LabCard>
    </Box>
  );
};
