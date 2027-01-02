import { isEqual } from 'lodash';
import React, { useState } from 'react';
import { DirectiveEditorProps, useCellValues } from '@mdxeditor/editor';

import { useReaderSession } from '../../../../ReaderSession';
import {
  getActivityStatus,
  getActivityStatusKey,
  readPassedScore,
  getInteractionData,
  isActivityDataMissing,
  AuContextProps,
  QuizContent,
  CTFContent,
  DownloadFileData,
  CodeRunnerContent,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import { Box, ThemeProvider, useTheme } from '@mui/material';
import { LabPlayback } from '../../../../../LabPlayback';
import {
  setProgress$,
  submitScore$,
  getActivityCache$,
  setActivityCache$,
} from '../../../../../mdx/state/vars';
import { AuQuiz } from '../../../../../quiz/Quiz';
import { AuCTF } from '../../../../../ctf/CTF';
import { FileDownloadLink } from '../../../../../../inputs/file-download/FileDownloadLink';
import { CodeRunner } from '../../../../../codeRunner/CodeRunner';
import { useLessonStyles } from '../../../../../hooks/useLessonStyles';
import { maxFormWidths } from '../../../../../hooks/useLessonThemeStyles';
import { ActivityDirectiveNode } from '@rapid-cmi5/cmi5-build-common';
import { useCoursePresentation } from '../../../../../mdx/contexts/PresentationContext';

import { PlaybackNotice } from '../../PlaybackBoundary';

/**
 * Non editable Activity View
 * @param param0
 * @returns
 */

export const ActivityPlayback: React.FC<
  DirectiveEditorProps<ActivityDirectiveNode>
> = ({ mdastNode }) => {
  const { name } = mdastNode; //scenario, quiz, etc.
  const [fromJson, setFromJson] = useState<any>(undefined);
  const [setProgress, submitScore, getActivityCache, setActivityCache] =
    useCellValues(
      setProgress$,
      submitScore$,
      getActivityCache$,
      setActivityCache$,
    );

  const {
    activeTab,
    isAuthenticated,
    isTestMode,
    unit,
    passMissing,
    lab,
    dismissResult,
    assets,
  } = useReaderSession();
  const slideGuid = unit?.courseStructure.slides[activeTab]?.slideGuid;

  const status =
    name === SlideActivityType.QUIZ && unit && slideGuid && fromJson?.cmi5QuizId
      ? getActivityStatus(
          unit.progress.activityStatus,
          slideGuid,
          fromJson.cmi5QuizId,
        )
      : undefined;
  const original = status?.completed && status.metadata?.['originalData'];
  const attempt =
    original &&
    typeof original === 'object' &&
    'activityContent' in original &&
    'scoreData' in original
      ? getInteractionData(original.activityContent, original.scoreData)
      : null;

  const auProps: Partial<AuContextProps> = {
    dismissResult: () => {
      if (slideGuid && fromJson?.cmi5QuizId) {
        dismissResult?.(slideGuid, fromJson.cmi5QuizId);
      }
    },
    setProgress: setProgress,
    submitScore: submitScore,
    setActivityCache,
    getActivityCache,
    activeTab: activeTab,
    isAuthenticated: isAuthenticated,
    isTestMode: isTestMode,
  };

  const muiTheme = useTheme();
  const { rc5Theme } = useCoursePresentation();
  const { activityTheme, innerActivitySx, outerSx, outerStyle } =
    useLessonStyles(
      rc5Theme,
      mdastNode?.attributes?.contentWidth,
      maxFormWidths.downloadsEditor,
      undefined,
      muiTheme.activity.backgroundColor,
      true,
      true,
    );

  // The quiz title is a sibling of the card. Both need the same column.
  const { maxWidth, marginLeft, marginRight } =
    innerActivitySx as React.CSSProperties;

  /** Get Default Form Data from MDAST Node */
  React.useEffect(() => {
    if (fromJson === undefined) {
      if (mdastNode?.children?.length > 0) {
        try {
          let jsonContent;
          const cnode = mdastNode.children[0];

          if (cnode.type === 'code') {
            jsonContent = cnode.value;
          } else if (cnode.type === 'paragraph') {
            const tnode = cnode.children[0];
            if (tnode.type === 'text') {
              jsonContent = tnode.value;
            }
          }
          setFromJson(jsonContent ? JSON.parse(jsonContent) || null : null);
        } catch {
          setFromJson(null);
        }
      } else {
        setFromJson(null);
      }
    }
  }, [mdastNode?.children, fromJson]);

  if (fromJson === null || isActivityDataMissing(name, fromJson))
    return <PlaybackNotice reason="activity" block={mdastNode} />;

  return (
    <div
      data-testid="directive-activity"
      data-activity-type={name}
      data-result-key={
        slideGuid &&
        name === SlideActivityType.QUIZ &&
        fromJson?.cmi5QuizId &&
        !readPassedScore(status)
          ? getActivityStatusKey(slideGuid, fromJson.cmi5QuizId)
          : undefined
      }
      style={{
        padding: 0,
        margin: 0,
        width: '100%',
      }}
    >
      <ThemeProvider theme={activityTheme}>
        {name === SlideActivityType.SCENARIO && fromJson && (
          <LabPlayback lab={fromJson}>
            {lab({
              kind: SlideActivityType.SCENARIO,
              auProps,
              content: fromJson,
              innerSx: innerActivitySx,
              outerSx,
              outerStyle,
            })}
          </LabPlayback>
        )}

        {name === SlideActivityType.QUIZ && fromJson && (
          <AuQuiz
            earlierPass={
              readPassedScore(status)
                ? passMissing
                  ? 'unconfirmed'
                  : 'kept'
                : undefined
            }
            submittedAnswers={
              attempt && isEqual(attempt.content.questions, fromJson.questions)
                ? attempt.score.allAnswers
                : undefined
            }
            auProps={auProps}
            content={fromJson as QuizContent}
            innerSx={{ ...innerActivitySx, boxSizing: 'border-box' }}
            outerSx={{
              ...outerSx,
              '& > h2': { maxWidth, marginLeft, marginRight },
            }}
            outerStyle={outerStyle}
          />
        )}

        {name === SlideActivityType.CTF && fromJson && (
          <AuCTF
            auProps={auProps}
            content={fromJson as CTFContent}
            innerSx={innerActivitySx}
            outerSx={outerSx}
            outerStyle={outerStyle}
          />
        )}
        {name === SlideActivityType.CODE_RUNNER && fromJson && (
          <CodeRunner
            key={activeTab}
            auProps={auProps}
            content={fromJson as CodeRunnerContent}
            innerSx={innerActivitySx}
            outerSx={outerSx}
            outerStyle={outerStyle}
          />
        )}
        {name === SlideActivityType.CONSOLES &&
          fromJson &&
          lab({
            kind: SlideActivityType.CONSOLES,
            auProps,
            content: fromJson,
            innerSx: innerActivitySx,
            outerSx,
            outerStyle,
          })}
      </ThemeProvider>
      {/* Downloads render on the slide background, not a dark activity panel,
          so they sit outside the activity card */}
      {name === 'download' && fromJson && (
        <Box>
          {fromJson.files.map((fileData: DownloadFileData) => {
            return (
              <FileDownloadLink
                fileData={fileData}
                auDir=""
                key={fileData.path}
                getLinkUrl={assets.resolve}
                filePath={`./Assets/Downloads/${fileData.path}`}
              />
            );
          })}
        </Box>
      )}
    </div>
  );
};
