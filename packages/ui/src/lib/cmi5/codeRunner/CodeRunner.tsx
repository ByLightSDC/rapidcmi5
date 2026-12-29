import {
  Alert,
  AlertTitle,
  Box,
  CircularProgress,
  SxProps,
  Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import { useContext, useEffect, useState } from 'react';

import { MonacoEditor, resolveMonacoLanguage } from '../../forms/MonacoEditor';

import {
  AuContextProps,
  ActivityScore,
  RC5ActivityTypeEnum,
  CodeRunnerContent,
  CodeRunnerSubmitResponse,
  OuterStyle,
} from '@rapid-cmi5/cmi5-build-common';

import { ButtonMainUi } from '../../utility/buttons';
import {
  CoursePresentationContext,
  useCoursePresentation,
} from '../mdx/contexts/PresentationContext';
import {
  maxFormWidths,
  useLessonThemeStyles,
} from '../hooks/useLessonThemeStyles';
import { useCodeRunnerApi } from '../../api/codeRunner/useCodeRunnerApi';

type CodeRunnerProps = {
  auProps: Partial<AuContextProps>;
  content: CodeRunnerContent;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
};

/**
 * The Tab key indents the code in the text editor, so the learner has to know how
 * to go on. In plain text the Tab key leaves the field.
 */
const leaveEditorHint =
  'To leave the editor with the keyboard, press Ctrl+M (Control+Shift+M on a Mac), then Tab.';

function buildCodeRunnerQuizId(content: CodeRunnerContent): string {
  if (content.cmi5QuizId) {
    return content.cmi5QuizId;
  }

  if (content.title) {
    return (
      content.title
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '-')
        .replace(/--+/g, '-')
        .replace(/^-|-$/g, '') + '-codeRunner'
    );
  }

  const contentHash = Math.abs(
    content.evaluator?.split('').reduce((acc: number, char: string) => {
      acc = (acc << 5) - acc + char.charCodeAt(0);
      return acc & acc;
    }, 0) || 0,
  )
    .toString(36)
    .slice(0, 8);

  return `codeRunner-activity-${contentHash}`;
}

function buildActivityContent(content: CodeRunnerContent): CodeRunnerContent {
  return {
    ...content,
    cmi5QuizId: buildCodeRunnerQuizId(content),
  };
}

export function CodeRunner({
  auProps,
  content,
  innerSx,
  outerSx,
  outerStyle,
}: CodeRunnerProps) {
  const { setProgress, submitScore, isAuthenticated, isTestMode } = auProps;
  const { rc5Theme } = useCoursePresentation();

  const { isCodeRunnerEnabled, executeCode } = useCodeRunnerApi();

  const monacoLanguage = resolveMonacoLanguage(
    content.programmingLanguage ?? 'javascript',
  );

  const { blockPadding, outerActivitySxWithConstrainedWidthForm } =
    useLessonThemeStyles(rc5Theme, maxFormWidths.codeRunnerPlayback);

  const [submissionStr, setSubmissionStr] = useState('');
  const [successStr, setSuccessStr] = useState('');
  const [errorStr, setErrorStr] = useState('');
  const [compileStr, setCompileStr] = useState('');
  const [isNotRun, setIsNotRun] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isTextEditorShown, setIsTextEditorShown] = useState(false);
  const editorName = `${content.title || 'Code'} editor`;

  useEffect(() => {
    setSubmissionStr(content.student ?? '');
  }, [content]);

  const submitActivityScore = (
    isSuccess: boolean,
    message: string,
    activityContent: CodeRunnerContent,
  ) => {
    if (!submitScore) return;

    const codeRunnerResponse: CodeRunnerSubmitResponse = {
      isSuccess,
      message,
    };

    const scoreData: ActivityScore = {
      activityType: RC5ActivityTypeEnum.codeRunner,
      activityContent,
      scoreData: codeRunnerResponse,
    };

    submitScore(scoreData);
  };

  const handleSubmit = async () => {
    if (isRunning) return;

    setSuccessStr('');
    setErrorStr('');
    setCompileStr('');
    setIsNotRun(false);
    setIsRunning(true);

    const activityContent = buildActivityContent(content);

    let result: Awaited<ReturnType<typeof executeCode>>;
    try {
      result = await executeCode(submissionStr, content);
    } catch {
      // This says nothing about the code of the learner, so it is not a result.
      setIsNotRun(true);
      return;
    } finally {
      setIsRunning(false);
    }

    const { cmpinfo, stderr, stdout, success } = result;
    // Compilation issue
    if (cmpinfo) {
      setCompileStr(cmpinfo);
      submitActivityScore(false, cmpinfo, activityContent);
      return;
    }

    // Full success
    if (success) {
      setSuccessStr(stdout || 'Submission passed successfully.');
      setProgress?.(true);
      submitActivityScore(true, stdout || 'Success', activityContent);
      return;
    }

    // Failure: show both stdout and stderr
    const failureMessage = [stdout, stderr].filter(Boolean).join('\n\n');
    setErrorStr(failureMessage || 'Submission failed.');
    submitActivityScore(
      false,
      failureMessage || 'Submission failed.',
      activityContent,
    );
  };

  if (!isTestMode && (!isAuthenticated || !isCodeRunnerEnabled))
    return (
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          p: 4,
          ...outerSx,
        }}
        {...outerStyle}
      >
        <Box sx={{ ...innerSx }}>
          <CircularProgress aria-label="CodeRunner is connecting" />
          <Typography color="text.secondary">
            CodeRunner is connecting...
          </Typography>
        </Box>
      </Box>
    );

  return (
    <Box
      className="paper-activity"
      sx={{
        ...outerSx,
      }}
      {...outerStyle}
    >
      <Box sx={{ padding: 2, ...innerSx }}>
        {isTestMode && !isCodeRunnerEnabled && (
          <Alert severity="info" sx={{ mb: 1.5 }}>
            Test mode active: no submission will be sent.
          </Alert>
        )}

        {content.title && (
          <Typography
            color="text.primary"
            align="center"
            variant="h3"
            sx={{ fontWeight: 800, pb: 1 }}
          >
            {content.title}
          </Typography>
        )}

        {content.description && (
          <Typography color="text.primary" sx={{ fontWeight: 800, p: 1 }}>
            {content.description}
          </Typography>
        )}

        {content.evaluator ? (
          <Box sx={{ overflow: 'hidden', m: 1 }}>
            <MonacoEditor
              height={400}
              language={monacoLanguage}
              value={submissionStr}
              onChange={(value) => setSubmissionStr(value ?? '')}
              ariaLabel={
                isTextEditorShown
                  ? `${editorName}. ${leaveEditorHint}`
                  : editorName
              }
              onMount={() => setIsTextEditorShown(true)}
            />
            {isTextEditorShown && (
              <Typography variant="caption" color="text.secondary">
                {leaveEditorHint}
              </Typography>
            )}
          </Box>
        ) : (
          <Alert
            severity="error"
            sx={{
              maxWidth: '480px',
              m: 1.5,
              mx: 'auto',
            }}
          >
            CodeRunner is missing an evaluation script.
          </Alert>
        )}
        {isTestMode && !executeCode && (
          <Alert severity="info" sx={{ m: 1 }}>
            Test mode active: no submission will be sent.
          </Alert>
        )}
        {successStr && (
          <Alert
            sx={{ m: 1, whiteSpace: 'pre-wrap' }}
            icon={<CheckIcon fontSize="inherit" />}
            severity="success"
          >
            <AlertTitle>Success</AlertTitle>
            {successStr}
          </Alert>
        )}

        {compileStr && (
          <Alert sx={{ m: 1, whiteSpace: 'pre-wrap' }} severity="warning">
            <AlertTitle>Compilation Error</AlertTitle>
            {compileStr}
          </Alert>
        )}

        {errorStr && (
          <Alert sx={{ m: 1, whiteSpace: 'pre-wrap' }} severity="error">
            <AlertTitle>Execution Failed</AlertTitle>
            {errorStr}
          </Alert>
        )}

        {isNotRun && (
          <Alert sx={{ m: 1 }} severity="warning">
            <AlertTitle>Your code could not be run</AlertTitle>
            The code runner has a problem. Nothing was submitted and your code
            is still here, so you can try again.
          </Alert>
        )}
        {content.evaluator && (
          <Box
            sx={{
              width: '100%',
              display: 'flex',
              justifyContent: 'center',
              m: 0.5,
              mt: 1.5,
            }}
          >
            {/* A disabled button would lose the focus, so the button only says
                that it is off and the handler ignores a second press. */}
            <ButtonMainUi
              onClick={handleSubmit}
              onKeyDown={(event) => {
                // The button keeps the focus, so a held Enter key would start
                // the next run as soon as this one ends.
                if (event.key === 'Enter' && event.repeat) {
                  event.preventDefault();
                }
              }}
              aria-disabled={isRunning || undefined}
              sxProps={{
                // The repeated & outweighs the colors that the theme gives to
                // each button without the disabled class, also under the pointer.
                '&&&&&[aria-disabled="true"]': {
                  borderStyle: 'none',
                  boxShadow: 2,
                  backgroundColor: 'action.disabledBackground',
                  backgroundImage: 'none',
                  color: 'text.secondary',
                  cursor: 'default',
                },
              }}
            >
              {isRunning ? 'Running…' : 'Submit'}
            </ButtonMainUi>
            {/* The result is read out by the alert that shows it. */}
            <span role="status" className="visually-hidden">
              {isRunning && 'Your code is running.'}
            </span>
          </Box>
        )}
      </Box>
    </Box>
  );
}

export default CodeRunner;
