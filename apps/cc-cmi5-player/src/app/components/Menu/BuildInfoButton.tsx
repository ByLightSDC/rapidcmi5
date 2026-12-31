import { Stack, Typography } from '@mui/material';
import { Info } from 'lucide-react';
import { useSelector } from 'react-redux';
import { courseDataSel } from '../../redux/auReducer';
import { CourseLogo } from '@rapid-cmi5/ui/reader';
import { InformationDialog } from './InformationDialog';

export default function BuildInfoButton() {
  const courseData = useSelector(courseDataSel);
  if (!courseData) return null;

  const rows = [
    { label: 'RapidCMI5 version', value: courseData.rc5Version },
    { label: 'Branch', value: courseData.gitBranch },
    { label: 'Remote', value: courseData.remoteGitUrl },
    {
      label: 'Build Time',
      value: courseData.buildTime
        ? new Date(courseData.buildTime).toLocaleString()
        : undefined,
    },
  ].filter((row) => Boolean(row.value));

  return (
    <InformationDialog title="About RapidCMI5" Icon={Info}>
      <Stack spacing={2}>
        <CourseLogo />
        {rows.map(({ label, value }) => (
          <Stack key={label} gap={0.5}>
            <Typography variant="subtitle2">{label}</Typography>
            <Typography variant="body2">{value}</Typography>
          </Stack>
        ))}
      </Stack>
    </InformationDialog>
  );
}
