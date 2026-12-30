import { useCallback, useEffect, useState } from 'react';
import { Contact, CircleUserRound } from 'lucide-react';
import { Stack, Typography } from '@mui/material';
import { useDispatch, useSelector } from 'react-redux';
import { classIdSel, studentIdSel } from '../../redux/auReducer';
import { cmi5Instance } from '../../session/cmi5';
import { classChangeModalId } from '../CourseModals';
import { ToolbarButton, setModal } from '@rapid-cmi5/ui';
import { InformationDialog } from './InformationDialog';

const featureFlagChangeClassRoom = false;

export default function StudentInfoButton() {
  const dispatch = useDispatch();
  const classId = useSelector(classIdSel);
  const studentId = useSelector(studentIdSel);

  const userName = cmi5Instance.getLaunchParameters().actor?.account?.name;
  const regId = cmi5Instance.getLaunchParameters().registration;

  const [password, setPassword] = useState('');
  const [clearUserName, setCleanUserName] = useState('');

  const getStrippedUserName = useCallback((inputName: string) => {
    const pcteCharindex = inputName.indexOf('@pcte.mil');
    if (pcteCharindex >= 0) {
      const cleanName = inputName.substring(0, pcteCharindex);
      setCleanUserName(cleanName);
      setPassword(`${cleanName}!`);
    } else {
      setCleanUserName(inputName);
      setPassword('');
    }
  }, []);

  useEffect(() => {
    if (userName) getStrippedUserName(userName);
  }, [userName, getStrippedUserName]);

  const infoRows = (
    <Stack gap={1.5}>
      {studentId && (
        <Typography variant="body2">Student Id:{studentId}</Typography>
      )}
      <Typography variant="body2">Registration Id:{regId}</Typography>
      {classId && <Typography variant="body2">Class Id:{classId}</Typography>}
      <Typography variant="body2">User Name:{clearUserName}</Typography>
      {password && <Typography variant="body2">Password:{password}</Typography>}
    </Stack>
  );

  return (
    <InformationDialog title="Student Information" Icon={CircleUserRound}>
      <Stack spacing={2}>
        {infoRows}
        {featureFlagChangeClassRoom && (
          <ToolbarButton
            Icon={Contact}
            label="Change ClassRoom"
            onClick={() =>
              dispatch(setModal({ type: classChangeModalId, id: '', name: '' }))
            }
          />
        )}
      </Stack>
    </InformationDialog>
  );
}
