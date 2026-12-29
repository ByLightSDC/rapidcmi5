import { useId } from 'react';
import { Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DoneIcon from '@mui/icons-material/Done';

function TrueFalse({
  handlePickAnswer,
  currentQuestion,
  currentAnswer,
  correctAnswer,
  isCorrect,
  isGraded,
}: {
  handlePickAnswer: (answer: string) => void;
  currentQuestion: number;
  currentAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  isGraded: boolean;
}) {
  // Two quizzes can be on one slide, and each needs its own group of choices.
  const groupName = useId();

  return (
    <div>
      <label key="True">
        {isGraded && 'true' === currentAnswer && (
          <div style={{ position: 'sticky', width: '0px', height: '0px' }}>
            <div style={{ position: 'absolute', right: 0 }}>
              {isCorrect && <DoneIcon color="success" />}
              {!isCorrect && <CloseIcon color="error" />}
            </div>
          </div>
        )}
        <input
          disabled={isGraded}
          className="sr-only peer"
          checked={currentAnswer === 'true'}
          onChange={() => handlePickAnswer('true')}
          type="radio"
          name={`${groupName}-${currentQuestion}`}
          value="True"
        />
        <div
          className={`py-2 px-5 my-3 rounded-lg border hover:border-blue-600 transition-colors duration-150 
          cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400
          ${currentAnswer === 'true' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-[color-mix(in_srgb,currentColor_5%,transparent)] border-[color-mix(in_srgb,currentColor_18%,transparent)]'}
          `}
        >
          True
        </div>
      </label>

      <label key="False">
        {isGraded && 'false' === currentAnswer && (
          <div style={{ position: 'sticky', width: '0px', height: '0px' }}>
            {isCorrect && (
              <DoneIcon
                sx={{ position: 'relative', right: '24px', top: '16px' }}
                color="success"
              />
            )}
            {!isCorrect && (
              <CloseIcon
                sx={{ position: 'relative', right: '24px', top: '16px' }}
                color="error"
              />
            )}
          </div>
        )}
        <input
          disabled={isGraded}
          className="sr-only peer"
          checked={currentAnswer === 'false'}
          onChange={() => handlePickAnswer('false')}
          type="radio"
          name={`${groupName}-${currentQuestion}`}
          value="False"
        />
        <div
          className={`py-2 px-5 my-3 rounded-lg border hover:border-blue-600 transition-colors duration-150 
      cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400
      ${currentAnswer === 'false' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-[color-mix(in_srgb,currentColor_5%,transparent)] border-[color-mix(in_srgb,currentColor_18%,transparent)]'}
      `}
        >
          False
        </div>
      </label>

      {isGraded && (
        <Typography
          align="center"
          sx={{ width: '100%', paddingRight: '28px', textAlign: 'center' }}
          variant="body2"
          color="text.primary"
        >
          {isCorrect
            ? 'Your Answer is Correct'
            : `The Correct Answer is ${correctAnswer}`}
        </Typography>
      )}
    </div>
  );
}

export default TrueFalse;
