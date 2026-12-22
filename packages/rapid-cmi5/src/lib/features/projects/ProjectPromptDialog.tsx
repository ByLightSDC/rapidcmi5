import { Box, Typography } from '@mui/material';
import { ModalDialog } from '@rapid-cmi5/ui';
import RepositoryCompatibilityDialog from '../../design-tools/rapidcmi5_mdx/ProjectSelection/Dialogs/RepositoryCompatibilityDialog';
import type { Answer, Prompt } from './projectHost';
import { holderText, safeText } from './projectLocation';

type Question = Exclude<Prompt, { kind: 'compatibility' }>;

function questionText(prompt: Question) {
  switch (prompt.kind) {
    case 'permission':
      return {
        title: 'Allow access to this folder?',
        message: `RapidCMI5 needs your permission to read and save files in ${prompt.folderName}. Your browser asks you next.`,
        confirm: 'Allow access',
        choice: 'allow',
      };
    case 'open-elsewhere':
      return {
        title: 'Open this folder anyway?',
        message: `${holderText(prompt.holder)}. If both save, one can overwrite the work of the other. Close the project there first, or open it anyway.`,
        confirm: 'Open anyway',
        choice: 'open-anyway',
      };
    case 'confirm-project':
      return {
        title: 'Is this the right project?',
        message: `RapidCMI5 can't tell whether this folder is the project you are looking for. It holds ${safeText(prompt.found)}.`,
        confirm: 'Use this folder',
        choice: 'confirm',
      };
  }
}

/** Asks what the host needs to know before it can open a project. */
export function ProjectPromptDialog({
  prompt,
  onAnswer,
}: {
  prompt: Prompt;
  onAnswer: (answer: Answer) => void;
}) {
  if (prompt.kind === 'compatibility') {
    return (
      <RepositoryCompatibilityDialog
        environment={prompt.environment}
        onClose={(proceed) => onAnswer(proceed ? { choice: 'copy' } : 'cancel')}
      />
    );
  }
  const { title, message, confirm, choice } = questionText(prompt);
  const courses = prompt.kind === 'confirm-project' ? prompt.courses : [];
  return (
    <ModalDialog
      testId="project-prompt-dialog"
      title={title}
      message={message}
      buttons={['Cancel', confirm]}
      dialogProps={{
        open: true,
        onClose: () => onAnswer('cancel'),
        fullWidth: true,
      }}
      handleAction={(index) => onAnswer(index === 1 ? { choice } : 'cancel')}
    >
      <Box sx={{ px: 3, pt: courses.length > 0 ? 2 : 0 }}>
        {courses.length > 0 && (
          <>
            <Typography component="div" variant="subtitle2">
              Courses in this folder
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 3 }}>
              {courses.map((course) => (
                <Typography key={course} component="li" variant="body2">
                  {course}
                </Typography>
              ))}
            </Box>
          </>
        )}
      </Box>
    </ModalDialog>
  );
}
