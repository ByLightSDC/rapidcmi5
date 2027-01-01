import { Box, Paper, Typography } from '@mui/material';
import {
  CodeRunnerContentSchema,
  DownloadFilesContentSchema,
  QuizQuestionSchema,
  RC5ActivityTypeEnum,
  ScenarioContentSchema,
} from '@rapid-cmi5/cmi5-build-common';
import { z } from 'zod/v4';

const feedback = z.unknown().optional();
const attributes = QuizQuestionSchema.shape.typeAttributes;
const question = QuizQuestionSchema.extend({
  title: z.string().optional(),
  feedback,
  typeAttributes: attributes.extend({
    correctAnswer: z.union([attributes.shape.correctAnswer, z.boolean()]),
    feedback,
    options: z
      .array(z.object({ text: z.string(), correct: z.boolean(), feedback }))
      .optional(),
  }),
});
const quiz = z.object({
  title: z.string().optional(),
  passingScore: z.number().optional(),
  questions: z.array(question),
});

function feedbackOf(value: unknown) {
  if (value == null || value === '') return null;
  return (
    <div>
      Feedback · {typeof value === 'string' ? value : JSON.stringify(value)}
    </div>
  );
}

function questionOf(item: z.infer<typeof question>, index: number) {
  const { options, matching, grading, correctAnswer } = item.typeAttributes;
  return (
    <Box key={index} component="li" sx={{ my: 1.5 }}>
      {item.title && <strong>{item.title}</strong>}
      <div>{item.question}</div>
      {grading === 'none' && <em>Ungraded</em>}
      {options?.map((option, index) => (
        <div key={index}>
          {option.text} {option.correct && <strong>· Correct</strong>}
          {feedbackOf(option.feedback)}
        </div>
      ))}
      {matching?.map(({ option, response }, index) => (
        <div key={index}>
          {option} → <strong>{response}</strong>
        </div>
      ))}
      {correctAnswer !== '' && (
        <div>
          Answer · <strong>{String(correctAnswer)}</strong>
        </div>
      )}
      {feedbackOf(item.feedback)}
      {feedbackOf(item.typeAttributes.feedback)}
    </Box>
  );
}

// Only the author's text is displayed. No activity runtime is mounted.
export function activityCard(
  name: string,
  source: string,
  writeOut: (text: string) => string,
) {
  const label = Object.entries(RC5ActivityTypeEnum).find(
    ([key]) => key === name,
  )?.[1];
  if (!label) return null;
  const data: unknown = JSON.parse(source, (_, value: unknown) =>
    typeof value === 'string' ? writeOut(value) : value,
  );
  let content;
  switch (name) {
    case 'quiz':
    case 'ctf': {
      const { title, passingScore, questions } = quiz.parse(data);
      content = (
        <>
          {title && <Typography variant="h6">{title}</Typography>}
          {passingScore !== undefined && (
            <div>Passing score · {passingScore}%</div>
          )}
          <Typography variant="subtitle2" sx={{ mt: 1 }}>
            Answer key
          </Typography>
          {questions.length ? (
            <ol>{questions.map(questionOf)}</ol>
          ) : (
            'No questions'
          )}
        </>
      );
      break;
    }
    case 'codeRunner': {
      const code = CodeRunnerContentSchema.parse(data);
      content = (
        <>
          <strong>{code.title}</strong>
          <div>{code.description}</div>
          <pre>{code.student}</pre>
          <strong>Evaluator</strong>
          <pre>{code.evaluator}</pre>
        </>
      );
      break;
    }
    case 'download':
      content = DownloadFilesContentSchema.parse(data).files.map(
        (file, index) => <div key={index}>{file.name}</div>,
      );
      break;
    default:
      content = ScenarioContentSchema.parse(data).name;
  }
  return (
    <Paper
      component="article"
      variant="outlined"
      sx={{ p: 2, my: 2, whiteSpace: 'pre-wrap' }}
    >
      <Typography variant="overline" color="text.secondary">
        {label}
      </Typography>
      {content}
    </Paper>
  );
}
