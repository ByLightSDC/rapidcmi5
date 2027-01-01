import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Stack,
  CircularProgress,
  SxProps,
  Typography,
} from '@mui/material';
import { Check, SquareTerminal } from 'lucide-react';
import { isDefaultActivityTitle } from '../../forms/activityTitle';
import { ActivityBody, ActivityCard } from '../ActivityCard';
import { activityLayout } from '../../styles/theme/activities';
import { controlSizes, productTokens } from '../../styles/theme';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePersistQuizProgress } from '../quiz/hooks/usePersistQuiz';

import { MonacoEditor, resolveMonacoLanguage } from '../../forms/MonacoEditor';

import {
  AuContextProps,
  ActivityScore,
  RC5ActivityTypeEnum,
  CodeRunnerContent,
  defaultCodeDescription,
  CodeRunnerSubmitResponse,
  OuterStyle,
} from '@rapid-cmi5/cmi5-build-common';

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

export function CodeRunner(props: CodeRunnerProps) {
  const { activeTab, getActivityCache, isAuthenticated, isTestMode } =
    props.auProps;
  const { rc5id } = props.content;
  const quizId = rc5id
    ? 'codeRunner/block/' + encodeURIComponent(rc5id)
    : 'codeRunner/' + encodeURIComponent(buildCodeRunnerQuizId(props.content));
  const readSlide =
    getActivityCache && (isAuthenticated || isTestMode) ? activeTab : undefined;
  return (
    <Program
      key={JSON.stringify([quizId, activeTab, readSlide])}
      {...props}
      quizId={quizId}
      readSlide={readSlide}
    />
  );
}

function Program({
  quizId,
  readSlide,
  auProps,
  content,
  innerSx,
  outerSx,
  outerStyle,
}: CodeRunnerProps & { quizId: string; readSlide?: number }) {
  const { description = defaultCodeDescription } = content;
  const { setProgress, submitScore, isAuthenticated, isTestMode } = auProps;

  const { isCodeRunnerEnabled, executeCode } = useCodeRunnerApi();

  const monacoLanguage = resolveMonacoLanguage(
    content.programmingLanguage ?? 'javascript',
  );

  const { activeTab, getActivityCache, setActivityCache } = auProps;
  const [loading, setLoading] = useState(readSlide !== undefined);
  const [submissionStr, setSubmissionStr] = useState(content.student ?? '');
  const [readFailed, setReadFailed] = useState(false);
  const edited = useRef(false);
  const answeredOn = useRef<number>();
  const getter = useRef(getActivityCache);
  getter.current = getActivityCache;
  const saveNow = usePersistQuizProgress({
    readyToPersist: edited,
    answeredOn,
    setActivityCache,
    allAnswers: useMemo(() => [submissionStr], [submissionStr]),
    quizId,
    activeTab,
  });
  useEffect(() => {
    if (readSlide === undefined) return;
    let closed = false;
    async function load(slideNumber: number) {
      try {
        const saved = await getter.current?.(RC5ActivityTypeEnum.quiz, {
          quizId,
          slideNumber,
        });
        if (closed) return;
        const program =
          saved && 'quizId' in saved ? saved.answers?.[0] : undefined;
        if (typeof program === 'string') setSubmissionStr(program);
      } catch {
        if (!closed) setReadFailed(true);
      } finally {
        if (!closed) setLoading(false);
      }
    }
    load(readSlide);
    return () => {
      closed = true;
    };
  }, [readSlide, quizId]);

  const [successStr, setSuccessStr] = useState('');
  const [errorStr, setErrorStr] = useState('');
  const [compileStr, setCompileStr] = useState('');
  const [isNotRun, setIsNotRun] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isTextEditorShown, setIsTextEditorShown] = useState(false);
  const starterLines = (content.student ?? '').split('\n').length;
  const initialHeight = Math.min(
    activityLayout.codeInitialLimit,
    starterLines * activityLayout.codeLineHeight + activityLayout.codeInset,
  );
  const editorName = `${content.title || 'Code'} editor`;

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
    if (isRunning || !isCodeRunnerEnabled) return;
    auProps.dismissResult?.();
    saveNow();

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

  if (loading) return <Typography role="status">Loading program...</Typography>;

  const connecting = !isTestMode && (!isAuthenticated || !isCodeRunnerEnabled);
  // The slide band clips even fixed suggestion menus at the bottom of the block.
  return (
    <Box
      sx={{ ...outerSx, clipPath: 'none', boxShadow: 'none' }}
      {...outerStyle}
    >
      <ActivityCard
        sx={{ ...innerSx, p: 0, mt: `${activityLayout.cardGap}px` }}
      >
        <ActivityBody
          py={activityLayout.panelPadding}
          px={activityLayout.panelPadding}
        >
          <Stack gap={1.5}>
            <Stack
              direction="row"
              gap={1.5}
              alignItems="center"
              color="var(--rc-link)"
            >
              <SquareTerminal
                size={controlSizes.headerIcon}
                strokeWidth={controlSizes.stroke}
                aria-hidden
              />
              <Typography
                component="span"
                fontSize={controlSizes.text}
                lineHeight="var(--rc-prose-leading)"
                fontWeight="var(--rc-heading-weight)"
              >
                Code Runner · {content.programmingLanguage || monacoLanguage}
              </Typography>
            </Stack>
            {connecting ? (
              <Stack direction="row" alignItems="center" gap={1}>
                <CircularProgress
                  size={controlSizes.icon}
                  aria-label="CodeRunner is connecting"
                />
                <Typography color="text.secondary">
                  CodeRunner is connecting...
                </Typography>
              </Stack>
            ) : (
              <>
                {isTestMode && (
                  <Alert severity="info">
                    {isCodeRunnerEnabled
                      ? 'Code runs on the configured service.'
                      : 'No code service is configured. Run your code in the LMS.'}{' '}
                    Your score and progress are not recorded.
                  </Alert>
                )}

                {content.title &&
                  !isDefaultActivityTitle(content.title, 'Code Runner') && (
                    <Typography
                      variant="h3"
                      fontSize={{
                        xs: activityLayout.compactTitle,
                        sm: productTokens.font.size.l,
                      }}
                      lineHeight={activityLayout.titleLeading}
                    >
                      {content.title}
                    </Typography>
                  )}
                {description && (
                  <Typography
                    sx={{ font: 'inherit', color: 'var(--rc-text)', pb: 0.75 }}
                  >
                    {description}
                  </Typography>
                )}
                {readFailed && (
                  <Alert severity="warning">
                    Your saved code could not be loaded. Editing here will
                    replace it.
                  </Alert>
                )}
                {content.evaluator ? (
                  <Stack gap={1}>
                    <Box
                      data-testid="code-editor-frame"
                      sx={{
                        boxSizing: 'border-box',
                        minHeight: activityLayout.codeMinHeight,
                        height: initialHeight,
                        resize: 'vertical',
                        // WebKit needs a scrollbar to offer the native resize handle.
                        overflow: 'auto scroll',
                        border: 'var(--rc-learner-rule)',
                        borderRadius: 'var(--rc-panel-radius)',
                        bgcolor: 'var(--rc-outline)',
                        py: 1,
                      }}
                    >
                      <MonacoEditor
                        height="100%"
                        language={monacoLanguage}
                        value={submissionStr}
                        onChange={(value) => {
                          edited.current = true;
                          answeredOn.current = activeTab;
                          setSubmissionStr(value ?? '');
                        }}
                        ariaLabel={
                          isTextEditorShown
                            ? `${editorName}. ${leaveEditorHint}`
                            : editorName
                        }
                        onMount={() => setIsTextEditorShown(true)}
                      />
                    </Box>
                    {isTextEditorShown && (
                      <Typography variant="caption" color="text.secondary">
                        {leaveEditorHint}
                      </Typography>
                    )}
                  </Stack>
                ) : (
                  <Alert severity="error">
                    CodeRunner is missing an evaluation script.
                  </Alert>
                )}
                {successStr && (
                  <Alert
                    sx={{ whiteSpace: 'pre-wrap' }}
                    icon={<Check size={controlSizes.icon} />}
                    severity="success"
                  >
                    <AlertTitle>Success</AlertTitle>
                    {successStr}
                  </Alert>
                )}

                {compileStr && (
                  <Alert sx={{ whiteSpace: 'pre-wrap' }} severity="warning">
                    <AlertTitle>Compilation Error</AlertTitle>
                    {compileStr}
                  </Alert>
                )}

                {errorStr && (
                  <Alert sx={{ whiteSpace: 'pre-wrap' }} severity="error">
                    <AlertTitle>Execution Failed</AlertTitle>
                    {errorStr}
                  </Alert>
                )}

                {isNotRun && (
                  <Alert severity="warning">
                    <AlertTitle>Your code could not be run</AlertTitle>
                    The code runner has a problem. Nothing was submitted and
                    your code is still here, so you can try again.
                  </Alert>
                )}
                {content.evaluator && (
                  <Stack direction="row" justifyContent="end">
                    {/* A disabled button would lose the focus, so the button only says
                that it is off and the handler ignores a second press. */}
                    <Button
                      variant="contained"
                      onClick={handleSubmit}
                      onKeyDown={(event) => {
                        // The button keeps the focus, so a held Enter key would start
                        // the next run as soon as this one ends.
                        if (event.key === 'Enter' && event.repeat) {
                          event.preventDefault();
                        }
                      }}
                      aria-disabled={
                        isRunning || !isCodeRunnerEnabled || undefined
                      }
                      sx={{
                        ...activityLayout.target,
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
                    </Button>
                    {/* The result is read out by the alert that shows it. */}
                    <span role="status" className="visually-hidden">
                      {isRunning && 'Your code is running.'}
                    </span>
                  </Stack>
                )}
              </>
            )}
          </Stack>
        </ActivityBody>
      </ActivityCard>
    </Box>
  );
}

export default CodeRunner;
