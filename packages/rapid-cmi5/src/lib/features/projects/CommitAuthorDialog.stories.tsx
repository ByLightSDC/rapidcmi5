import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-webpack5';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { CommitAuthor, CommitAuthorDialog } from './CommitAuthorDialog';

function CommitAuthorStory({ gitAccount }: { gitAccount?: CommitAuthor }) {
  const [open, setOpen] = useState(true);
  const [result, setResult] = useState('');
  const close = (text: string) => {
    setResult(text);
    setOpen(false);
  };
  return (
    <Box
      sx={{ p: 3, minHeight: '100vh', bgcolor: 'background.default' }}
      component="main"
    >
      <Button variant="contained" onClick={() => setOpen(true)}>
        Commit
      </Button>
      <Typography role="status">{result}</Typography>
      <CommitAuthorDialog
        open={open}
        gitAccount={gitAccount}
        onAnswer={({ name, email }) =>
          close(`Committed by ${name} (${email}).`)
        }
        onCancel={() => close('Nothing was committed.')}
      />
    </Box>
  );
}

const meta: Meta<typeof CommitAuthorStory> = {
  title: 'Projects/Commit author',
  component: CommitAuthorStory,
};
export default meta;

type Story = StoryObj<typeof CommitAuthorStory>;

export const NoAccount: Story = {};

export const FromGitAccount: Story = {
  args: { gitAccount: { name: 'Ann Author', email: 'ann@example.com' } },
};
