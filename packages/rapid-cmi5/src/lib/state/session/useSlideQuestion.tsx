import { Stack, Typography } from '@mui/material';
import { ModalDialog } from '@rapid-cmi5/ui';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { OutsideChange } from '../../services/course/partialSaveError';

type Answer = 'cancel' | 'useOther' | 'keepMine';

const choices: Record<string, [string, Answer][]> = {
  outline: [['Save mine', 'keepMine']],
  delete: [
    ['Delete the file', 'keepMine'],
    ['Keep the file', 'useOther'],
  ],
  edit: [
    ['Use the other text', 'useOther'],
    ['Keep my text', 'keepMine'],
  ],
};

/** Asks which text stays when another program changed slides of this save. */
export function useSlideQuestion() {
  const [slides, setSlides] = useState<OutsideChange[]>();
  const pending = useRef<(answer: Answer) => void>();

  const answer = useCallback((choice: Answer) => {
    pending.current?.(choice);
    pending.current = undefined;
    setSlides(undefined);
  }, []);
  // A save must not wait for a question that nobody can see any more.
  useEffect(() => () => pending.current?.('cancel'), []);

  const askAboutSlides = useCallback((changed: OutsideChange[]) => {
    pending.current?.('cancel');
    setSlides(changed);
    return new Promise<Answer>((resolve) => {
      pending.current = resolve;
    });
  }, []);

  const kind = slides?.[0]?.kind ?? 'edit';
  const options = choices[kind];
  const isOne = slides?.length === 1;
  const slideQuestion = slides && (
    <ModalDialog
      inset
      testId="slide-question"
      maxWidth="xs"
      title={
        kind === 'outline'
          ? 'Another program changed the course outline.'
          : isOne
            ? 'This slide was changed outside the app.'
            : 'These slides were changed outside the app.'
      }
      dialogProps={{ open: true, fullWidth: true }}
      buttons={['Cancel', ...options.map(([label]) => label)]}
      handleAction={(index) => answer(options[index - 1]?.[1] ?? 'cancel')}
    >
      <Stack spacing={1}>
        {slides.map(({ path, title }) => (
          <div key={path}>
            <Typography>{title}</Typography>
            <Typography
              variant="body2"
              sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}
            >
              {path}
            </Typography>
          </div>
        ))}
        <Typography>
          {kind === 'delete'
            ? 'A file you keep stays in its folder but is no longer part of the course.'
            : kind === 'outline'
              ? 'A Git command or an assistant may have changed the outline. Save mine replaces it. Cancel keeps your edits in the editor. To load the other outline, choose “Discard unsaved changes” in the course menu.'
              : isOne
                ? 'Choose the text that stays. The other one is dropped.'
                : 'Choose the text that stays for all of them. The other one is dropped.'}
        </Typography>
      </Stack>
    </ModalDialog>
  );
  return { askAboutSlides, slideQuestion };
}
