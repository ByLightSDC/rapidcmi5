import { useDispatch, useSelector } from 'react-redux';
import { Stack, Tabs, Typography } from '@mui/material';
import { GitBranch } from 'lucide-react';
import { TabMainUi, controlSizes } from '@rapid-cmi5/ui';
import { RootState } from '../../../state/store/store';
import {
  gitViewCurrentTab,
  setGitViewCurrentTab,
} from '../../../state/store/courseBuilderReducer';

export const GitDrawer = () => {
  const dispatch = useDispatch();
  const currentBranch = useSelector(
    (state: RootState) => state.repoManager.currentBranch,
  );
  const currentTab = useSelector(gitViewCurrentTab);

  return (
    <Stack gap={1} sx={{ paddingInline: 1, overflowY: 'auto' }}>
      <Stack
        direction="row"
        role="group"
        aria-label="Current branch"
        alignItems="center"
        gap={1}
        sx={{ paddingInline: 1 }}
      >
        <GitBranch size={controlSizes.smallIcon} aria-hidden />
        <Typography variant="body2" noWrap title={currentBranch ?? undefined}>
          {currentBranch || 'No branch selected'}
        </Typography>
      </Stack>
      <Tabs
        orientation="vertical"
        aria-label="Git Tabs"
        value={currentTab}
        onChange={(_, value) => dispatch(setGitViewCurrentTab(value))}
      >
        <TabMainUi label="File Status" />
        <TabMainUi label="Commit History" />
      </Tabs>
    </Stack>
  );
};
