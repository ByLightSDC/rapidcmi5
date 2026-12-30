import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  $isDirectiveNode,
  DirectiveEditorProps,
  rootEditor$,
  useCellValue,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';

import {
  Alert,
  Box,
  Stack,
  ThemeProvider,
  Typography,
  useTheme,
} from '@mui/material';

import { CodeRunnerForm } from '../../../../features/codeRunner/components/CodeRunnerForm';

import { QuizForm } from '../../../../features/quiz/components/QuizForm';
import { useAuContext } from '../../../../state/course/useAuContext';
import { useDispatch } from 'react-redux';
import {
  $getNodeByKey,
  COMMAND_PRIORITY_CRITICAL,
  LexicalCommand,
  REDO_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  UNDO_COMMAND,
} from 'lexical';

import { DownloadFilesForm } from './DownloadFilesForm';
import {
  RC5ActivityTypeEnum,
  ActivityJsonNode,
  ActivityContent,
  DirectiveToActivityMapping,
  ScenarioContent,
  ContentWidthEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  LabPlayback,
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
  BlockDeleteButton,
  BlockSettingsButton,
  BlockTools,
  ActivityDirectiveNode,
  useCoursePresentation,
  FieldCaptureContext,
  useFieldAttachment,
  removeBlock,
} from '@rapid-cmi5/ui';

import { LabNotice } from './LabNotice';
import ScenarioMock from './ScenarioMock';
import {
  updateScenario,
  updateTeamScenario,
} from '../../../../state/store/courseBuilderReducer';
import { ScenarioActivityForm } from '../../../../features/scenarios/components/forms/ScenarioActivityForm';
import {
  scenarioDirectiveName,
  teamDirectiveName,
} from '../../../../features/scenarios/components/forms/scenarioDeploymentType';

/**
 * Returns the JSON text of an activity. Older versions saved it as a paragraph
 * instead of a code block.
 */
const getActivityText = (
  children: ActivityDirectiveNode['children'] | undefined,
): string | undefined => {
  const childNode = children?.[0];
  if (childNode?.type === 'code') {
    return (childNode as ActivityJsonNode).value;
  }
  if (childNode?.type === 'paragraph') {
    const textNode = childNode.children[0];
    return textNode?.type === 'text' ? textNode.value : undefined;
  }
  return undefined;
};

/** Returns the activity content, or undefined when it cannot be read. */
const parseActivityText = (
  text: string | undefined,
): ActivityContent | undefined => {
  if (text === undefined) return undefined;
  try {
    const json: unknown = JSON.parse(text);
    return json && typeof json === 'object' && !Array.isArray(json)
      ? (json as ActivityContent)
      : undefined;
  } catch {
    debugLogError('Could not parse activity JSON');
    return undefined;
  }
};

/**
 * The form values behind each content that a save wrote. A form can close and
 * leave values that the block refused, and this tells which save they belong
 * to, also after the block was deleted and restored.
 */
const savedValues = new WeakMap<object, unknown>();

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
  const [rc5id, setRC5Id] = useState<string>();
  const [fromJson, setFromJson] = useState<ActivityContent>();
  const updateMdastNode = useMdastNodeUpdater();
  const isEditable = parentEditor.isEditable();
  const isPlayback = useCellValue(editorInPlayback$);
  const rootEditor = useCellValue(rootEditor$);
  // scenario activities can be renamed between :::scenario and :::consoles,
  // so memoized callbacks read the current name from here
  const directiveNameRef = useRef(name);
  directiveNameRef.current = name;
  // The content this block wrote to the document last.
  const writtenText = useRef<string>();

  // The last saved content. It keeps its identity while the text is unchanged,
  // so that other updates of the node do not restart a preview.
  const savedText = getActivityText(mdastNode?.children);
  const savedJson = useMemo(() => parseActivityText(savedText), [savedText]);
  const unreadable = savedText !== undefined && savedJson === undefined;

  // The form resets when its default data changes, so fromJson stays the same
  // while the author edits and is replaced once when the preview closes.
  const [wasPlayback, setWasPlayback] = useState(isPlayback);
  if (wasPlayback !== isPlayback) {
    setWasPlayback(isPlayback);
    if (!isPlayback) {
      setFromJson(savedJson);
    }
  }
  const activityJson = isPlayback ? savedJson : fromJson;
  // The directive name says which kind of content the JSON holds.
  const activity = activityJson
    ? ({ name, content: activityJson } as DirectiveToActivityMapping)
    : undefined;
  const scenario =
    activity?.name === scenarioDirectiveName ||
    activity?.name === teamDirectiveName
      ? activity.content
      : undefined;

  const auProps = useAuContext();

  const muiTheme = useTheme();

  const { rc5Theme } = useCoursePresentation();
  const {
    blockAppearanceOpen,
    contentWidthDisplay,
    innerActivitySx,
    activityTheme,
    outerSx,
    outerStyle,
    setBlockAppearanceOpen,
    setContentWidth,
  } = useLessonStyles(
    rc5Theme,
    mdastNode?.attributes?.contentWidth,
    maxFormWidths.downloadsEditor,
    undefined,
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
    writtenText.current = updatedJson;

    //treat json as transient code block so it is more easily editable in raw view
    const updatedCodeBlock = {
      ...firstChild,
      type: 'code',
      lang: 'json',
      value: updatedJson,
    };
    const draft = field?.pendingDraft();
    if (draft) savedValues.set(updatedCodeBlock, draft.values);

    const write = () =>
      updateMdastNode({
        ...mdastNode,
        name: directiveName ?? mdastNode.name,
        children: [updatedCodeBlock],
      });
    // Only the slide has a Properties pane outside the editor. A nested editor
    // must finish its write before it notifies its parent about the change.
    if (parentEditor === rootEditor) {
      parentEditor.update(write, {
        discrete: true,
        tag: SKIP_DOM_SELECTION_TAG,
      });
    } else write();
  };

  /**
   * A form can save late, after its block was removed. The scenario would then
   * be restored on the lesson although no block refers to it. This read also
   * applies a removal that is still queued.
   */
  const isBlockPresent = () =>
    parentEditor.read(
      () => $getNodeByKey(lexicalNode.getKey())?.isAttached() ?? false,
    );

  /**
   * Returns why the document does not hold the content that the form saved
   * last, so that a capture of the slide does not count it as saved.
   */
  const holdsWrittenText = () =>
    parentEditor.read(() => {
      const node = $getNodeByKey(lexicalNode.getKey());
      if (!$isDirectiveNode(node) || !node.isAttached()) {
        return 'The block was removed before its change was saved.';
      }
      const text = getActivityText(
        (node.getMdastNode() as ActivityDirectiveNode).children,
      );
      return text !== undefined && text === writtenText.current
        ? undefined
        : 'The block does not hold the saved change.';
    });
  const field = useFieldAttachment(
    rootEditor,
    `${lexicalNode.getKey()}:activity`,
    holdsWrittenText,
  );

  const nodeKey = lexicalNode.getKey();
  // A lab also changes the lesson, which Undo in the slide does not reach.
  const followsHistory =
    name !== scenarioDirectiveName && name !== teamDirectiveName;

  /**
   * Gives the form the content of the block after Undo, Redo or another change
   * from outside. Otherwise its next save would bring the old content back.
   */
  useEffect(() => {
    if (!followsHistory) return;
    return parentEditor.registerUpdateListener(
      ({ editorState, prevEditorState, tags }) => {
        const node = $getNodeByKey(nodeKey, editorState);
        const previous = $getNodeByKey(nodeKey, prevEditorState);
        if (node === previous || !$isDirectiveNode(node)) return;
        const text = getActivityText(
          (node.getMdastNode() as ActivityDirectiveNode).children,
        );
        // Undo can also take back a save that left the text as it was, because
        // the form held a value that the block does not accept.
        if (!tags.has('historic')) {
          const previousText = $isDirectiveNode(previous)
            ? getActivityText(
                (previous.getMdastNode() as ActivityDirectiveNode).children,
              )
            : undefined;
          if (text === writtenText.current || text === previousText) return;
        } else if ($isDirectiveNode(previous)) {
          const [undone] = previous.getMdastNode().children;
          const [current] = node.getMdastNode().children;
          // Undo took back something else, such as the width of the block, so
          // the form keeps what the author typed.
          if (undone && undone === current) return;
          // Undo took back the save of values that the block refused. Their
          // form may have closed, and then no other form can settle them.
          if (
            field &&
            undone &&
            savedValues.has(undone) &&
            savedValues.get(undone) === field.pendingDraft()?.values
          ) {
            field.take();
          }
        }
        const content = parseActivityText(text);
        if (!content) return;
        writtenText.current = text;
        setFromJson(content);
      },
    );
  }, [field, followsHistory, nodeKey, parentEditor]);

  /**
   * Saves text that still waits in the form before Undo or Redo runs, so that
   * it is a step of its own. The slide handles these keys in a form field too.
   */
  useEffect(() => {
    if (!followsHistory || !rootEditor || !field) return;
    const saveBefore = (command: LexicalCommand<void>) =>
      rootEditor.registerCommand(
        command,
        (_payload, editor) => {
          const draft = field.pendingDraft();
          // A draft with an error was saved already and the block refused it.
          if (!draft || draft.error) return false;
          const repeat = () => {
            editor.dispatchCommand(command, undefined);
          };
          // The save reads the editor, which is not possible inside a command.
          // The field keeps the reason of a failure and shows it on a save.
          Promise.resolve()
            .then(() => field.capture(new AbortController().signal))
            .then(repeat, repeat);
          return true;
        },
        COMMAND_PRIORITY_CRITICAL,
      );
    const removeUndo = saveBefore(UNDO_COMMAND);
    const removeRedo = saveBefore(REDO_COMMAND);
    return () => {
      removeUndo();
      removeRedo();
    };
  }, [field, followsHistory, rootEditor]);

  /**
   * Save callback for all activities
   * @param {ActivityKind} activity
   * @param {*} data Form Data
   */
  const onSave = (activity: RC5ActivityTypeEnum, data: ActivityContent) => {
    if (!isBlockPresent()) {
      debugLog('Skipped saving an activity that was removed');
      return;
    }

    //update scenario in redux & course data if im a scenario activity
    // A new block has no uuid until a scenario is chosen, but the lesson still
    // has to know about it, so that a second one cannot be inserted.
    const { uuid, name: scenarioName } = data as ScenarioContent;
    const scenarioRef = { uuid, name: scenarioName };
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
    if (directiveName && directiveName !== previousName) {
      directiveNameRef.current = directiveName;
      // The form reloads when the name changes, so it needs the content just saved.
      setFromJson(data);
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

  const onDelete = useCallback(() => {
    if (directiveNameRef.current === scenarioDirectiveName) {
      dispatch(updateScenario({ scenario: undefined }));
    } else if (directiveNameRef.current === teamDirectiveName) {
      dispatch(updateTeamScenario({ scenario: undefined }));
    }
    removeBlock({ parentEditor, lexicalNode });
  }, [dispatch, lexicalNode, parentEditor]);

  /** Shared context menu */
  const contextMenu = useMemo(() => {
    if (!isPlayback) {
      const tools = (
        <>
          <BlockSettingsButton
            blockKey={lexicalNode.getKey()}
            onOpen={() => setBlockAppearanceOpen(true)}
          />

          <BlockDeleteButton
            after={{ parentEditor, lexicalNode }}
            blockKey={lexicalNode.getKey()}
            onDelete={onDelete}
          />
        </>
      );
      return activity?.name === 'download' ? (
        <BlockTools>{tools}</BlockTools>
      ) : (
        tools
      );
    }
    return undefined;
  }, [
    activity?.name,
    isPlayback,
    lexicalNode,
    onDelete,
    parentEditor,
    setBlockAppearanceOpen,
  ]);

  /** Get Default Form Data from MDAST Node */
  React.useEffect(() => {
    if (fromJson || unreadable) return;
    if (!savedJson) {
      debugLogError('Missing activity content');
      return;
    }
    // stash local rc5 id, pull from json OR generate
    if (Object.prototype.hasOwnProperty.call(savedJson, 'rc5id')) {
      setRC5Id(savedJson['rc5id']);
    } else {
      setRC5Id(generateId());
    }
    setFromJson(savedJson);
  }, [fromJson, generateId, savedJson, unreadable]);

  if (unreadable) {
    return (
      <Alert
        severity="error"
        action={
          !isPlayback && (
            <BlockDeleteButton
              blockKey={lexicalNode.getKey()}
              onDelete={onDelete}
            />
          )
        }
      >
        This activity could not be read. Use Edit Markdown to repair it.
      </Alert>
    );
  }

  return (
    <FieldCaptureContext.Provider value={field}>
      <div
        style={{
          padding: 0,
          margin: 0,
          width: '100%',
        }}
      >
        <ThemeProvider theme={activityTheme ?? muiTheme}>
          {scenario && (
            <>
              {isPlayback && (
                <LabPlayback
                  lab={name === scenarioDirectiveName ? scenario : undefined}
                >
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
                </LabPlayback>
              )}
              {!isPlayback && <LabNotice isTeam={name === teamDirectiveName} />}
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
          {activity?.name === 'quiz' && (
            <>
              {isPlayback && (
                <AuQuiz
                  auProps={auProps}
                  content={activity.content}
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
                  defaultFormData={activity.content}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                  onSave={onSave}
                />
              )}
            </>
          )}
          {activity?.name === 'ctf' && (
            <>
              {isPlayback &&
                (!Array.isArray(activity.content.questions) ||
                activity.content.questions.length === 0 ? (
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
                    content={activity.content}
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
                  defaultFormData={activity.content}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                  onSave={onSave}
                />
              )}
            </>
          )}
          {activity?.name === 'codeRunner' && (
            <>
              {isPlayback && (
                <CodeRunner
                  auProps={auProps}
                  content={activity.content}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                />
              )}
              {!isPlayback && (
                <CodeRunnerForm
                  blockKey={lexicalNode.getKey()}
                  contextMenu={contextMenu}
                  crudType={isEditable ? FormCrudType.edit : FormCrudType.view}
                  defaultFormData={activity.content}
                  innerSx={innerActivitySx}
                  outerSx={outerSx}
                  outerStyle={outerStyle}
                  onSave={onSave}
                />
              )}
            </>
          )}
        </ThemeProvider>
        {activity?.name === 'download' && (
          <DownloadFilesForm
            contextMenu={contextMenu}
            crudType={
              isEditable && !isPlayback
                ? FormCrudType.edit
                : FormCrudType.preview
            }
            defaultFormData={activity.content}
            testId={rc5id}
            onSave={onSave}
            innerSx={innerActivitySx}
            outerSx={outerSx}
            outerStyle={outerStyle}
          />
        )}
      </div>
      <BlockAppearanceForm
        blockKey={lexicalNode.getKey()}
        open={blockAppearanceOpen}
        currentContentWidth={contentWidthDisplay}
        onClose={() => setBlockAppearanceOpen(false)}
        onSave={onContentWidthChange}
      />
    </FieldCaptureContext.Provider>
  );
};
