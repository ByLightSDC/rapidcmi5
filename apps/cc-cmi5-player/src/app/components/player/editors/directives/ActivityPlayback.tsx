import React, { useState } from 'react';
import { DirectiveEditorProps, useCellValues } from '@mdxeditor/editor';

import ScenarioConsoles from '../../../scenario/ScenarioConsoles';
import TeamScenarioExercise from '../../../team-consoles/TeamScenarioExercise';
import { dismissResult } from '../../../../redux/progressNotificationReducer';
import { useDispatch, useSelector } from 'react-redux';
import { courseAUProgressSel } from '../../../../redux/auReducer';
import type { RootState } from '../../../../redux/store';
import { getActivityStatusKey } from '../../../../utils/ActivityStatusKey';
import { activeTabSel } from '../../../../redux/navigationReducer';
import { useCMI5Session } from '../../../../hooks/useCMI5Session';
import { Box, ThemeProvider, useTheme } from '@mui/material';
import {
  AuContextProps,
  ScenarioContent,
  QuizContent,
  CTFContent,
  DownloadFileData,
  CodeRunnerContent,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import {
  LabPlayback,
  setProgress$,
  submitScore$,
  getActivityCache$,
  setActivityCache$,
  AuQuiz,
  AuCTF,
  FileDownloadLink,
  CodeRunner,
  useLessonStyles,
  maxFormWidths,
  ActivityDirectiveNode,
  useCoursePresentation,
} from '@rapid-cmi5/ui';
import { isActivityDataMissing } from '../../../../utils/CourseAUProgressHelpers';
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

  const dispatch = useDispatch();
  const activeTab = useSelector(activeTabSel);
  const slideGuid = useSelector(
    (state: RootState) =>
      courseAUProgressSel(state)?.courseStructure.slides[activeTab]?.slideGuid,
  );
  const { isAuthenticated, isTestMode } = useCMI5Session();

  const auProps: Partial<AuContextProps> = {
    dismissResult: () => {
      if (slideGuid && fromJson?.cmi5QuizId) {
        dispatch(
          dismissResult(getActivityStatusKey(slideGuid, fromJson.cmi5QuizId)),
        );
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
      style={{
        padding: 0,
        margin: 0,
        width: '100%',
      }}
    >
      <ThemeProvider theme={activityTheme}>
        {name === SlideActivityType.SCENARIO && fromJson && (
          <LabPlayback lab={fromJson}>
            <ScenarioConsoles
              auProps={auProps}
              content={{
                name: (fromJson as ScenarioContent).name ?? '',
                uuid: (fromJson as ScenarioContent).uuid,
                promptClassId: (fromJson as ScenarioContent).promptClass,
              }}
              innerSx={innerActivitySx}
              outerSx={outerSx}
              outerStyle={outerStyle}
            />
          </LabPlayback>
        )}

        {name === SlideActivityType.QUIZ && fromJson && (
          <AuQuiz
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
            auProps={auProps}
            content={fromJson as CodeRunnerContent}
            innerSx={innerActivitySx}
            outerSx={outerSx}
            outerStyle={outerStyle}
          />
        )}
        {name === SlideActivityType.CONSOLES && fromJson && (
          <>
            <TeamScenarioExercise
              auProps={auProps}
              content={fromJson as ScenarioContent}
              innerSx={innerActivitySx}
              outerSx={outerSx}
              outerStyle={outerStyle}
            />
          </>
        )}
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
                filePath={`./Assets/Downloads/${fileData.path}`}
              />
            );
          })}
        </Box>
      )}
    </div>
  );
};
