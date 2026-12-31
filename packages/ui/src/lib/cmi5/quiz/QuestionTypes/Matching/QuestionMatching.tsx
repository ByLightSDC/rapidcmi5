import React, { useEffect, useId, useState } from 'react';
import { controlSizes } from '../../../../styles/theme/controls';
import Grid from '@mui/material/Grid2';
import Typography from '@mui/material/Typography';

import { ResultBadge } from '../../ResultBadge';
import { QuizQuestion } from '@rapid-cmi5/cmi5-build-common';
import { SelectorMainUi } from '../../../../inputs/selectors/selectors';

function Matching({
  question,
  handlePickAnswer,
  currentQuestion,
  currentAnswers,
  isCorrect,
  isGraded,
}: {
  question: QuizQuestion;
  handlePickAnswer: (answers: string[]) => void;
  currentQuestion: number;
  currentAnswers: string[];
  isCorrect?: boolean;
  isGraded: boolean;
}) {
  const pairs = question.typeAttributes?.matching || [];
  const idPrefix = useId();
  const [answers, setAnswers] = useState<string[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<string[]>(
    new Array(pairs.length).fill(''),
  );

  /**
   * UE to initially shuffle the choices and set the correct answers to display on review
   */

  useEffect(() => {
    const shuffled = [...pairs.map((p) => p.response)].sort(
      () => Math.random() - 0.5,
    );
    setAnswers(shuffled);
  }, [currentQuestion, pairs]);

  /**
   * UE to handle resetting selected answers
   */
  useEffect(() => {
    if (!isGraded && currentAnswers === null) {
      setSelectedAnswers(new Array(pairs.length).fill(''));
    } else if (currentAnswers) {
      setSelectedAnswers(currentAnswers);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGraded, currentAnswers]);

  /**
   * Handle dropdown selection
   * @param {number} index item number
   * @param {string} response answer selected
   */
  const handleSelectChange = (index: number, response: string) => {
    // The selections can still have the number of rows of the question before.
    const updatedAnswers = pairs.map((_, row) => selectedAnswers[row] ?? '');
    updatedAnswers[index] = response;
    handlePickAnswer(updatedAnswers);
  };

  return (
    <Grid
      container
      columnSpacing={1}
      rowSpacing={1.25}
      sx={{ width: '100%', alignItems: 'center' }}
    >
      {pairs.map((p, index) => (
        <React.Fragment key={index}>
          <Grid size={{ xs: 12, sm: 6 }} key={p.option}>
            {isGraded && isCorrect !== undefined && (
              <ResultBadge correct={currentAnswers?.[index] === p.response} />
            )}
            <Typography
              id={`${idPrefix}-option-${index}`}
              sx={{ whiteSpace: 'pre-wrap', fontWeight: 'bold' }}
            >
              {p.option}
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            {isGraded ? (
              <>
                <Typography>
                  {currentAnswers?.[index] || 'No answer'}
                </Typography>
                {isCorrect !== undefined &&
                  currentAnswers?.[index] !== p.response && (
                    <Typography variant="body2">
                      Expected match: {p.response}
                    </Typography>
                  )}
              </>
            ) : (
              <SelectorMainUi
                allowItemWrapping={true}
                label="Match"
                // The option and the chosen match name the field together.
                SelectProps={{
                  sx: {
                    minHeight: controlSizes.target,
                    '@media (pointer: coarse)': {
                      minHeight: controlSizes.touch,
                    },
                    '& [role="combobox"]': {
                      '@media (pointer: coarse)': {
                        paddingBlock: 1.375,
                      },
                    },
                  },
                  SelectDisplayProps: {
                    id: `${idPrefix}-match-${index}`,
                    'aria-labelledby': `${idPrefix}-option-${index} ${idPrefix}-match-${index}`,
                  },
                }}
                defaultValue={selectedAnswers[index] || ''}
                options={answers}
                onSelect={(newValue: string) => {
                  handleSelectChange(index, newValue);
                }}
              />
            )}
          </Grid>
        </React.Fragment>
      ))}
    </Grid>
  );
}

export default Matching;
