import React, {
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DirectiveEditorProps,
  useCellValue,
  useLexicalNodeRemove,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';

import {
  Box,
  IconButton,
  Stack,
  ThemeProvider,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material';

import { CodeRunnerForm } from '../../../../features/codeRunner/components/CodeRunnerForm';

import { QuizForm } from '../../../../features/quiz/components/QuizForm';
import { useAuContext } from '../../data-hooks/useAuContext';
import DeleteIconButton from '../components/DeleteIconButton';
import { useDispatch } from 'react-redux';
import PaletteIcon from '@mui/icons-material/Palette';

import { DownloadFilesForm } from './DownloadFilesForm';
import {
  RC5ActivityTypeEnum,
  ActivityJsonNode,
  ActivityContent,
  DirectiveToActivityMapping,
  ContentWidthEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  useTimeStampUUID,
  editorInPlayback$,
  debugLog,
  debugLogError,
  jsonFormatSpaces,
  FormCrudType,
  AuQuiz,
  AuCTF,
  CodeRunner,
  useLessonStyles,
  maxFormWidths,
  BlockAppearanceForm,
  ActivityDirectiveNode,
  InsertLineReturnButton,
  useCoursePresentation,
} from '@rapid-cmi5/ui';

import ScenarioMock from './ScenarioMock';
import {
  updateScenario,
  updateTeamScenario,
} from '../../../../redux/courseBuilderReducer';
import { ScenarioActivityForm } from '../../../../features/scenarios/components/forms/ScenarioActivityForm';
import {
  scenarioDirectiveName,
  teamDirectiveName,
} from '../../../../features/scenarios/components/forms/scenarioDeploymentType';

/**
 * MDX Editor for Activities
 * @param param0 <ActivityDirectiveNode>
 * @returns
 */
export const ActivityEditor: React.FC<
  DirectiveEditorProps<ActivityDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const { generateId } = useTimeStampUUID();
  const { name } = mdastNode; //scenario, quiz, etc.
  const dispatch = useDispatch();
  const removeNode = useLexicalNodeRemove();
  const [rc5id, setRC5Id] = useState<string>();
  const [fromJson, setFromJson] = useState<DirectiveToActivityMapping>();
  const updateMdastNode = useMdastNodeUpdater();
  const isEditable = parentEditor.isEditable();
  const isPlayback = useCellValue(editorInPlayback$);
  // scenario activities can be renamed between :::scenario and :::consoles,
  // so memoized callbacks read the current name from here
  const directiveNameRef = useRef(name);
  directiveNameRef.current = name;
  const scenario =
    fromJson?.name === scenarioDirectiveName || fromJson?.name === teamDirectiveName
      ? fromJson.content
      : undefined;

  const auProps = useAuContext();

  const muiTheme = useTheme();

  const { rc5Theme } = useCoursePresentation();
  const {
    blockAppearanceOpen,
    contentWidthDisplay,
    innerActivitySx,
    outerSx,
    outerStyle,
    setBlockAppearanceOpen,
    setContentWidth,
  } = useLessonStyles(
    rc5Theme,
    mdastNode?.attributes?.contentWidth,
    maxFormWidths.downloadsEditor,
    muiTheme.palette.background.paper,
    muiTheme.activity.backgroundColor,
    isPlayback,
    false,
  );

  /**
   * Update lexical node with form data
   * @param {*} data Form Data
   * @param {string} [directiveName] Rename the directive (scenario <-> consoles)
   */
  const saveFormDataToLexical = (
    data: ActivityContent,
    directiveName?: ActivityDirectiveNode['name'],
  ) => {
    if (!mdastNode.children || mdastNode.children.length === 0) {
      debugLogError('Missing children!');
      return;
    }
    const firstChild = mdastNode.children[0];

    //inject local internal id if none present
    if (!Object.prototype.hasOwnProperty.call(data, 'rc5id')) {
      data = { ...data, rc5id: rc5id };
    }

    const updatedJson = JSON.stringify(data, null, jsonFormatSpaces);

    //treat json as transient code block so it is more easily editable in raw view
    const updatedCodeBlock = {
      ...firstChild,
      type: 'code',
      lang: 'json',
      value: updatedJson,
    };

    updateMdastNode({
      ...mdastNode,
      name: directiveName ?? mdastNode.name,
      children: [updatedCodeBlock],
    });
  };

  /**
   * Save callback for all activities
   * @param {ActivityKind} activity
   * @param {*} data Form Data
   */
  const onSave = (activity: RC5ActivityTypeEnum, data: ActivityContent) => {
    //update scenario in redux & course data if im a scenario activity
    const scenarioRef = 'uuid' in data && data.uuid
      ? { uuid: data.uuid, name: data.name }
      : undefined;
    const previousName = directiveNameRef.current;
    let directiveName: ActivityDirectiveNode['name'] | undefined;
    if (activity === RC5ActivityTypeEnum.scenario) {
      directiveName = scenarioDirectiveName;
      dispatch(updateScenario({ scenario: scenarioRef }));
      if (previousName === teamDirectiveName) {
        dispatch(updateTeamScenario({ scenario: undefined }));
      }
    } else if (activity === RC5ActivityTypeEnum.consoles) {
      directiveName = teamDirectiveName;
      debugLog('updateTeamScenario (save activity)', data);
      dispatch(updateTeamScenario({ scenario: scenarioRef }));
      if (previousName === scenarioDirectiveName) {
        dispatch(updateScenario({ scenario: undefined }));
      }
    }
    if (directiveName) {
      directiveNameRef.current = directiveName;
    }
    saveFormDataToLexical(data, directiveName);
  };

  /** Update mdast node when content width changes */
  const onContentWidthChange = (newContentWidth?: ContentWidthEnum) => {
    setContentWidth(newContentWidth);

    const attrs = { ...mdastNode.attributes } as Record<string, string>;

    if (newContentWidth) {
      attrs['contentWidth'] = newContentWidth;
    } else {
      delete attrs['contentWidth'];
    }

    updateMdastNode({
      ...mdastNode,
      attributes: attrs,
    });
  };

  /** Shared context menu */
  const contextMenu = useMemo(() => {
    const onDelete = () => {
      if (directiveNameRef.current === scenarioDirectiveName) {
        dispatch(updateScenario({ scenario: undefined }));
      } else if (directiveNameRef.current === teamDirectiveName) {
        dispatch(updateTeamScenario({ scenario: undefined }));
      }
      removeNode();
    };

    /* Gutter buttons — absolutely positioned to the right of the decorator */
    if (!isPlayback) {
      return (
        <Box
          sx={{
            backgroundColor:
              muiTheme.palette.mode === 'dark' ? '#282b30e6' : '#EEEEEEe6',
            position: 'absolute',
            right: 0,
            top: 0,
          }}
        >
          <Tooltip title="Block Appearance">
            <IconButton
              onClick={() => setBlockAppearanceOpen(true)}
              size="small"
            >
              <PaletteIcon fontSize="small" />
            </IconButton>
          </Tooltip>

          <InsertLineReturnButton
            parentEditor={parentEditor}
            lexicalNode={lexicalNode}
          />
          <DeleteIconButton onDelete={onDelete} />
        </Box>
      );
    }
    return undefined;
  }, [
    isPlayback,
    lexicalNode,
    muiTheme.palette.mode,
    dispatch,
    removeNode,
    parentEditor,
    setBlockAppearanceOpen,
  ]);

  /** Get Default Form Data from MDAST Node */
  React.useEffect(() => {
    if (!fromJson) {
      if (mdastNode?.children?.length > 0) {
        try {
          let jsonNode;
          const childNode = mdastNode.children[0];
          if (childNode.type === 'code') {
            jsonNode = childNode as ActivityJsonNode;
          }
          // We need to support the old style not in code blocks
          else if (childNode.type === 'paragraph') {
            const textNode = childNode.children[0];
            if (textNode.type !== 'text') return;
            jsonNode = textNode as ActivityJsonNode;
          }

          if (!jsonNode) return;

          const json: ActivityContent = JSON.parse(jsonNode.value);
          if (!json || typeof json !== 'object' || Array.isArray(json)) return;
          // stash local rc5 id, pull from json OR generate
          if (Object.prototype.hasOwnProperty.call(json, 'rc5id')) {
            setRC5Id(json['rc5id']);
          } else {
            setRC5Id(generateId());
          }
          setFromJson({ name, content: json } as DirectiveToActivityMapping);
        } catch (e) {
          //TODO validation here like we do in source view
          console.log(e);
        }
      } else {
        debugLogError('Missing activity children');
      }
    }
  }, [fromJson, generateId, mdastNode?.children, name]);

  return (
    <>
      <div
        style={{
          padding: 0,
          margin: 0,
          width: '100%',
        }}
      >
        <ActivityThemeWrapper isPlayback={isPlayback}>
          {scenario && (
            <>
              {isPlayback && (
                <ScenarioMock
                  activity={
                    name === teamDirectiveName
                      ? RC5ActivityTypeEnum.consoles
                      : RC5ActivityTypeEnum.scenario
                  }
                  scenarioName={scenario.name}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                />
              )}
              {!isPlayback && (
                <ScenarioActivityForm
                  contextMenu={contextMenu}
                  crudType={isEditable ? FormCrudType.edit : FormCrudType.view}
                  defaultFormData={scenario}
                  directiveName={name}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                  onSave={onSave}
                />
              )}
            </>
          )}
          {fromJson?.name === 'quiz' && (
            <>
              {isPlayback && (
                <AuQuiz
                  auProps={auProps}
                  content={fromJson.content}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                />
              )}
              {!isPlayback && (
                <QuizForm
                  activityType={RC5ActivityTypeEnum.quiz}
                  contextMenu={contextMenu}
                  crudType={isEditable ? FormCrudType.edit : FormCrudType.view}
                  defaultFormData={fromJson.content}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                  onSave={onSave}
                />
              )}
            </>
          )}
          {fromJson?.name === 'ctf' && (
            <>
              {isPlayback &&
                (fromJson.content.questions.length === 0 ? (
                  <Stack
                    direction="column"
                    sx={{ ...outerStyle }}
                    {...outerStyle}
                  >
                    <Box sx={{ ...innerActivitySx }}>
                      <Typography sx={{ fontWeight: 'bold' }}>CTF</Typography>
                      <Typography>{'CTF has no questions.'}</Typography>
                    </Box>
                  </Stack>
                ) : (
                  <AuCTF
                    auProps={auProps}
                    content={fromJson.content}
                    innerSx={innerActivitySx}
                    outerSx={outerSx}
                    outerStyle={outerStyle}
                  />
                ))}
              {!isPlayback && (
                <QuizForm
                  activityType={RC5ActivityTypeEnum.ctf}
                  contextMenu={contextMenu}
                  crudType={isEditable ? FormCrudType.edit : FormCrudType.view}
                  defaultFormData={fromJson.content}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                  onSave={onSave}
                />
              )}
            </>
          )}
          {fromJson?.name === 'codeRunner' && (
            <>
              {isPlayback && (
                <CodeRunner
                  auProps={auProps}
                  content={fromJson.content}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                />
              )}
              {!isPlayback && (
                <CodeRunnerForm
                  contextMenu={contextMenu}
                  crudType={isEditable ? FormCrudType.edit : FormCrudType.view}
                  defaultFormData={fromJson.content}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                  onSave={onSave}
                />
              )}
            </>
          )}
        </ActivityThemeWrapper>
        {fromJson?.name === 'download' && (
          <DownloadFilesForm
            contextMenu={contextMenu}
            crudType={
              isEditable && !isPlayback
                ? FormCrudType.edit
                : FormCrudType.preview
            }
            defaultFormData={fromJson.content}
            testId={rc5id}
            onSave={onSave}
            innerSx={innerActivitySx}
            outerSx={outerSx}
            outerStyle={outerStyle}
          />
        )}
      </div>
      <BlockAppearanceForm
        open={blockAppearanceOpen}
        currentContentWidth={contentWidthDisplay}
        onClose={() => setBlockAppearanceOpen(false)}
        onSave={onContentWidthChange}
      />
    </>
  );
};

/**
 * update theme with overrides from cfg file
 */

const ActivityThemeWrapper = ({
  children,
  isPlayback,
}: {
  children: React.ReactNode;
  isPlayback: boolean;
}) => {
  const { currentTheme } = useCoursePresentation();

  if (isPlayback && currentTheme?.palette?.info?.light) {
    return <ThemeProvider theme={currentTheme}>{children}</ThemeProvider>;
  }
  return children;
};
