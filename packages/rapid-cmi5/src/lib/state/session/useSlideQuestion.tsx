import { Stack, Typography } from '@mui/material';
import { ModalDialog } from '@rapid-cmi5/ui';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { OutsideChange } from '../../services/course/partialSaveError';

type Answer = 'cancel' | 'useOther' | 'keepMine';

const answers: Answer[] = ['cancel', 'useOther', 'keepMine'];
const buttons = ['Cancel', 'Use the other text', 'Keep my text'];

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

  const isOne = slides?.length === 1;
  const slideQuestion = slides && (
    <ModalDialog
      inset
      testId="slide-question"
      maxWidth="xs"
      title={
        isOne
          ? 'This slide was changed outside the app.'
          : 'These slides were changed outside the app.'
      }
      dialogProps={{ open: true, fullWidth: true }}
      buttons={buttons}
      handleAction={(index) => answer(answers[index])}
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
          {isOne
            ? 'Nothing is saved yet. Choose the text that stays. The other one is dropped.'
            : 'Nothing is saved yet. Choose the text that stays for all of them. The other one is dropped.'}
        </Typography>
      </Stack>
    </ModalDialog>
  );
  return { askAboutSlides, slideQuestion };
}
