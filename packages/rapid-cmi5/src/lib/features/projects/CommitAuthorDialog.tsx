import { FormEvent, useId, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { emailProblem } from '@rapid-cmi5/cmi5-build-common';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
  ModalDialog,
  TextFieldMainUi,
} from '@rapid-cmi5/ui';
import { dialogSx } from './NewProjectDialog';
import { optionalNameProblem } from './newProjectForm';

export interface CommitAuthor {
  name: string;
  email: string;
}

/**
 * Asks who makes the first commit of a project that has no author yet. The
 * caller goes on with the same commit after onAnswer, and commits nothing and
 * keeps the message after onCancel.
 */
export function CommitAuthorDialog({
  open,
  ...props
}: {
  open: boolean;
  gitAccount?: CommitAuthor;
  onAnswer: (author: CommitAuthor) => void;
  onCancel: () => void;
}) {
  return open ? <OpenCommitAuthorDialog {...props} /> : null;
}

function OpenCommitAuthorDialog({
  gitAccount,
  onAnswer,
  onCancel,
}: {
  gitAccount?: CommitAuthor;
  onAnswer: (author: CommitAuthor) => void;
  onCancel: () => void;
}) {
  const idPrefix = useId();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(gitAccount?.name ?? '');
  const [email, setEmail] = useState(gitAccount?.email ?? '');
  const [submitted, setSubmitted] = useState(false);
  // One question gives one answer, whatever mix of clicks and keys arrives.
  const answeredRef = useRef(false);

  const nameProblem = name.trim()
    ? optionalNameProblem(name)
    : 'Enter your name.';
  const addressProblem = email.trim()
    ? emailProblem(email.trim())
    : 'Enter your email.';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (nameProblem) {
      nameRef.current?.focus();
    } else if (addressProblem) {
      emailRef.current?.focus();
    } else if (!answeredRef.current) {
      answeredRef.current = true;
      onAnswer({ name: name.trim(), email: email.trim() });
    }
  };

  return (
    <ModalDialog
      testId="commit-author-dialog"
      title="Who is making this commit?"
      buttons={[]}
      maxWidth="sm"
      sxProps={{ overflowY: 'auto' }}
      dialogProps={{
        open: true,
        fullWidth: true,
        sx: dialogSx,
        transitionDuration: reducedMotion ? 0 : undefined,
        onClose: (_event: object, reason: string) => {
          if (reason === 'escapeKeyDown') onCancel();
        },
      }}
    >
      <Box component="form" noValidate onSubmit={submit} sx={{ pb: 3 }}>
        <Stack spacing={2}>
          <Typography>
            Git keeps a name and an email with every commit. Your answer is kept
            for this project.
          </Typography>
          <TextFieldMainUi
            id={`${idPrefix}name`}
            inputRef={nameRef}
            autoFocus
            label="Author name"
            required
            defaultValue={name}
            error={submitted && Boolean(nameProblem)}
            helperText={submitted ? nameProblem : undefined}
            isClearable={false}
            isFullWidth
            onChange={setName}
          />
          <TextFieldMainUi
            id={`${idPrefix}email`}
            inputRef={emailRef}
            label="Author email"
            required
            defaultValue={email}
            error={submitted && Boolean(addressProblem)}
            helperText={submitted ? addressProblem : undefined}
            isClearable={false}
            isFullWidth
            onChange={setEmail}
          />
          <Stack
            direction="row"
            spacing={1}
            sx={{ justifyContent: 'flex-end' }}
          >
            <ButtonModalCancelUi onClick={onCancel}>Cancel</ButtonModalCancelUi>
            <ButtonModalMainUi
              type="submit"
              startIcon={undefined}
              sx={{ px: 2 }}
            >
              Commit
            </ButtonModalMainUi>
          </Stack>
        </Stack>
      </Box>
    </ModalDialog>
  );
}
