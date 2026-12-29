import React, {
  useCallback,
  useContext,
  useImperativeHandle,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  StrikeThroughSupSubToggles,
  Separator,
  usePublisher,
  markdownProcessingError$,
  viewMode$,
  useCellValue,
  useRealm,
  useCellValues,
  useTranslation,
} from '@mdxeditor/editor';
import { CLEAR_HISTORY_COMMAND } from 'lexical';

/** Icons */
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import ArtTrackIcon from '@mui/icons-material/ArtTrack';
import ScreenShareIcon from '@mui/icons-material/ScreenShare';
import { MarkdownIconSvg } from './constants';
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch';

import { alpha, Box, Divider, Stack, useTheme } from '@mui/material';
import { useSelector } from 'react-redux';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useAskBeforeUnload } from '../../../services/storage/useAskBeforeUnload';
import { registerUnsavedText } from '../../../services/storage/unsavedText';
import { RC5Context } from '../../../state/course/RC5Context';

import {
  editorInPlayback$,
  courseTheme$,
  CONTENT_UPDATED_COMMAND,
  toolbarRect$,
  maxSlideWidth$,
  debugLog,
  flushPendingFields,
  getFieldDrafts,
  getOpenFieldNames,
  hasUnsavedFieldDrafts,
  leaveOutClosedFields,
  useHasFieldDrafts,
  useCoursePresentation,
} from '@rapid-cmi5/ui';

import { displayData } from '../../../state/store/courseBuilderReducer';
import { SlideMenu } from '../menu/SlideMenu';
import { SaveSlideButton } from './components/SaveSlideButton';
import { LessonStyleButton } from './components/LessonStyleButton';
import { BlockTypeSelect } from './components/BlockTypeSelect';

import { InsertAccordion } from './components/InsertAccordion';
import { InsertAudio } from './components/InsertAudio';
import { InsertAnimation } from './components/InsertAnimation';
import { InsertBlockMenu } from './components/InsertBlockMenu';
import { InsertCodeBlock } from './components/InsertCodeBlock';
import { InsertFile } from './components/InsertFile';
import { InsertGrid } from './components/InsertGrid';
import { InsertImage } from './components/InsertImage';
import { InsertSteps } from './components/InsertSteps';
import { InsertTabs } from './components/InsertTabs';
import { InsertVideo } from './components/InsertVideo';
import { InsertLayoutBox } from './components/InsertLayoutBox';
import { InsertLink } from './components/InsertLink';
import { InsertThematicBreak } from './components/InsertThematicBreak';
import { InsertTable } from './components/InsertTable';
import { ColorTextSplitButton } from './components/ColorTextSplitButton';
import { HighlightSplitButton } from './components/HighlightSplitButton';
import { LanguageSpanButton } from './components/LanguageSpanButton';
import { TextFxButton } from './components/TextFxButton';

import { MUIButtonWithTooltip } from './components/MUIButtonWithTooltip';
import { BoldItalicUnderlineToggles } from './components/BoldItalicUnderlineToggles';
import { ListsToggle } from './components/ListsToggle';
import { UndoRedo } from './components/UndoRedo';
import { InsertQuotes } from './components/InsertQuotes';
import { InsertStatements } from './components/InsertStatements';
import { useRC5Prompts } from '../../../state/dialogs/useRC5Prompts';

/** What the page asks of the fields of the open slide before leaving it. */
export type SlideFields = {
  /** Writes waiting changes into the slide. */
  flush: () => void;
  /** Names the open fields with a change that the slide does not hold. */
  getUnsavedNames: () => (string | undefined)[];
};

/**
 * A toolbar component that includes all toolbar components.
 * Notice that some of the buttons will work only if you have the corresponding plugin enabled, so you should use it only for testing purposes.
 * You'll probably want to create your own toolbar component that includes only the buttons that you need.
 * @group Toolbar Components
 */
export const RapidCmi5Toolbar = ({
  slideFieldsRef,
}: {
  slideFieldsRef?: React.Ref<SlideFields>;
}) => {
  const changeViewMode = usePublisher(viewMode$);
  const { askAboutUnsavedField, getMarkdownData, saveSlide } =
    useContext(RC5Context);
  const { rc5Theme } = useCoursePresentation();
  const realm = useRealm();
  const viewmode = useCellValue(viewMode$);
  const content = useSelector(displayData);
  const [editor] = useLexicalComposerContext();
  useAskBeforeUnload(useHasFieldDrafts(editor));
  const toolbarRef = useRef<HTMLDivElement>(null);
  const extraToolbarRef = useRef<HTMLDivElement>(null);

  const [isMoreTextTools, setIsMoreTextTools] = useState(false);

  const isPlayback = useCellValue(editorInPlayback$);
  const [viewMode, importError] = useCellValues(
    viewMode$,
    markdownProcessingError$,
  );
  // Edits made while the slide failed to import are never exported, so the
  // controls that change its content are only offered without an import error.
  const hasImportError = importError !== null;
  // The forms stay mounted behind Markdown. Writing them there would replace
  // the text the author is editing in the source view.
  const flushFields = useCallback(() => {
    if (viewMode === 'rich-text' && !hasImportError) flushPendingFields(editor);
  }, [editor, hasImportError, viewMode]);
  useImperativeHandle(
    slideFieldsRef,
    () => ({
      flush: flushFields,
      getUnsavedNames: () => getOpenFieldNames(editor),
    }),
    [editor, flushFields],
  );

  const t = useTranslation();
  const theme = useTheme();

  const disabledIconColor = alpha(theme.palette.divider, 0.25);
  const activeIconColor = theme.palette.text.primary;

  const { promptTestInPlayer } = useRC5Prompts();

  /**
   * themed icon
   */
  const markDownIcon = useMemo(() => {
    if (viewMode === 'source') {
      return MarkdownIconSvg(disabledIconColor);
    }
    return MarkdownIconSvg(activeIconColor);
  }, [viewMode, disabledIconColor, activeIconColor]);

  /**
   * UE sets view to Rich Text Editor on mount
   */
  useEffect(() => {
    realm.pub(editorInPlayback$, false);
    changeViewMode('rich-text');
  }, [changeViewMode, realm]);

  // A field that the slide text does not hold yet would be lost as well.
  useEffect(
    () =>
      registerUnsavedText({
        isUnsaved: () => getFieldDrafts(editor).length > 0,
        texts: () => {
          const drafts = getFieldDrafts(editor);
          if (drafts.length === 0) return [];
          const text = JSON.stringify(drafts, null, 2);
          return [{ name: 'unfinished-fields.json', text }];
        },
        fields: {
          areUnsaved: () => hasUnsavedFieldDrafts(editor),
          leaveOutClosed: () => leaveOutClosedFields(editor),
        },
      }),
    [editor],
  );

  useEffect(() => {
    realm.pub(courseTheme$, rc5Theme);
  }, [rc5Theme, realm]);

  useEffect(() => {
    if (getMarkdownData() !== content) {
      editor.dispatchCommand(CONTENT_UPDATED_COMMAND, undefined);
      editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
    }
  }, [content, editor, getMarkdownData]);

  useEffect(() => {
    debugLog('viewmode', viewmode);
  }, [viewmode]);

  useLayoutEffect(() => {
    if (!toolbarRef.current) return;

    const measure = () => {
      if (toolbarRef.current) {
        // Get the position relative to the viewport
        const rect = toolbarRef.current.getBoundingClientRect();

        //store for other components
        toolbarRect$.value = rect;

        //set width in css so we can tell activities to ignore content width settings
        document.documentElement.style.setProperty(
          '--panel-width',
          `${rect.left}px`,
        );

        //max slide width
        maxSlideWidth$.value = window.innerWidth - rect.left;
      }
    };

    const observer = new ResizeObserver(measure);
    observer.observe(toolbarRef.current);

    return () => observer.disconnect();

    // Ensure the ref is attached to a DOM element and that element exists
  }, []);

  return (
    <Box
      ref={toolbarRef}
      sx={{
        backgroundColor: 'background.default',
        width: '100%',
        minHeight: '40px',
        borderBottom: `1px solid ${alpha(theme.palette.divider, 0.15)}`,
        position: 'sticky',
        top: 0,
        left: 0,
        zIndex: 1500, // Above drawer roots (1400) so toolbar buttons are never blocked
      }}
    >
      {/* Scroll container */}
      <Box
        sx={{
          overflowX: 'auto',
          overflowY: 'hidden',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <Stack direction="column" spacing={1} sx={{ padding: 1 }}>
          {viewmode === 'rich-text' && !isPlayback && hasImportError && (
            // Course Appearance changes the course and not the slide, so it stays
            // in the place it has in the editing row.
            <Stack
              direction="row"
              sx={{
                minHeight: '32px',
                alignItems: 'center',
                justifyContent: 'flex-end',
              }}
            >
              <LessonStyleButton />
              <Stack direction="row" sx={{ visibility: 'hidden' }}>
                <InsertAnimation />
                <InsertBlockMenu />
              </Stack>
            </Stack>
          )}
          {viewmode === 'rich-text' && !isPlayback && !hasImportError && (
            <Stack direction="row" spacing={1}>
              <Stack
                direction="row"
                spacing={0}
                sx={{ flexGrow: 1, minWidth: 0 }}
              >
                <BoldItalicUnderlineToggles />
                <ColorTextSplitButton />
                <HighlightSplitButton />

                <TextFxButton />
                <Stack
                  direction="row"
                  sx={{
                    borderColor: isMoreTextTools ? 'divider' : 'transparent',
                    borderRadius: 1,
                    borderStyle: 'solid',
                    borderWidth: 1,
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <MUIButtonWithTooltip
                    title={
                      isMoreTextTools
                        ? 'Less Text Tools...'
                        : 'More Text Tools...'
                    }
                    onClick={() => setIsMoreTextTools(!isMoreTextTools)}
                  >
                    {isMoreTextTools ? (
                      <UnfoldLessIcon fontSize="medium" />
                    ) : (
                      <UnfoldMoreIcon fontSize="medium" />
                    )}
                  </MUIButtonWithTooltip>
                  {isMoreTextTools && (
                    <Stack direction="row" sx={{ marginLeft: -1 }}>
                      <StrikeThroughSupSubToggles />
                      <LanguageSpanButton />
                    </Stack>
                  )}
                </Stack>
                <Separator />
                <ListsToggle />
                <InsertLink />
                <Separator />
                <BlockTypeSelect />
                <Separator />
                <Stack
                  id="mask-buttons"
                  ref={extraToolbarRef}
                  direction="row"
                  sx={{
                    display: 'flex',
                    flexGrow: 1,
                    minWidth: 0,
                    position: 'relative',
                    flexWrap: 'nowrap',
                    overflow: 'hidden',
                  }}
                >
                  <InsertImage />
                  <InsertVideo />
                  <InsertAudio />
                  <InsertFile />
                  <InsertCodeBlock />
                  <InsertGrid />
                  <InsertLayoutBox />
                  <InsertAccordion />
                  <InsertQuotes />
                  <InsertStatements />
                  <InsertSteps />
                  <InsertTable />
                  <InsertTabs />
                  <InsertThematicBreak />
                </Stack>
                <Stack
                  id="static"
                  direction="row"
                  sx={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    minWidth: '104px',
                    flexGrow: 0,
                    flexShrink: 0,
                  }}
                >
                  <Separator />
                  <LessonStyleButton />
                  <InsertAnimation />
                  <InsertBlockMenu />
                </Stack>
              </Stack>
            </Stack>
          )}
          {(viewmode === 'source' ||
            (viewmode === 'rich-text' && isPlayback)) && (
            <Box sx={{ minHeight: '32px' }}></Box>
          )}
          <Stack
            direction="row"
            spacing={1}
            sx={{
              display: 'flex',
              alignItems: 'flex-end',
              width: '100%',
            }}
          >
            <Stack
              id="save-menu"
              direction="row"
              spacing={1}
              sx={{
                flexGrow: 1,
                display: 'flex',
                alignItems: 'center',
                maxHeight: '32px',
              }}
            >
              {/* Undo and Redo stay mounted while hidden, because they only learn
                  what can be undone from events sent while they are mounted. */}
              <Stack
                direction="row"
                spacing={1}
                sx={{
                  alignItems: 'center',
                  visibility: hasImportError ? 'hidden' : 'visible',
                }}
              >
                <UndoRedo />
              </Stack>
              <SaveSlideButton />
            </Stack>
            <Stack
              id="slide-menu"
              direction="row"
              spacing={1}
              sx={{
                background: alpha(theme.palette.primary.light, 0.1), //'background.default',
                borderRadius: '24px',
                border: `1px solid ${alpha(theme.palette.primary.main, 0.5)}`,
                height: '34px',
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              <SlideMenu />
            </Stack>
            <Stack
              id="mode-menu"
              direction="row"
              spacing={1}
              sx={{
                display: 'flex',
                justifyContent: 'flex-end',
                alignItems: 'center',
                flexGrow: 1,
              }}
            >
              <Stack
                direction="row"
                sx={{
                  borderRadius: 4,
                  paddingLeft: 0.5,
                  paddingRight: 0.5,
                  height: '34px',
                  transition:
                    'transform 120ms ease, background-color 120ms ease',
                }}
              >
                <MUIButtonWithTooltip
                  title={t('toolbar.richText', 'Edit Rich Text')}
                  onClick={() => {
                    flushFields();
                    changeViewMode('rich-text');
                    realm.pub(editorInPlayback$, false);
                  }}
                  disabled={viewMode === 'rich-text' && !isPlayback}
                >
                  <ArtTrackIcon
                    sx={{
                      fontSize: '32px',
                      color:
                        viewMode === 'rich-text' && !isPlayback
                          ? disabledIconColor
                          : activeIconColor,
                      fill:
                        viewMode === 'rich-text' && !isPlayback
                          ? disabledIconColor
                          : activeIconColor,
                    }}
                  />
                </MUIButtonWithTooltip>
                <Divider
                  orientation="vertical"
                  color="divider"
                  flexItem
                  sx={{ mx: 0 }}
                />
                <MUIButtonWithTooltip
                  title="Preview"
                  onClick={() => {
                    flushFields();
                    // The preview closes the fields and their unsaved text.
                    if (askAboutUnsavedField()) return;
                    changeViewMode('rich-text');
                    realm.pub(editorInPlayback$, true);
                  }}
                  disabled={viewMode === 'rich-text' && isPlayback}
                >
                  <ScreenShareIcon
                    sx={{
                      color:
                        viewMode === 'rich-text' && isPlayback
                          ? disabledIconColor
                          : activeIconColor,
                      fill:
                        viewMode === 'rich-text' && isPlayback
                          ? disabledIconColor
                          : activeIconColor,
                    }}
                  />
                </MUIButtonWithTooltip>

                <Divider
                  orientation="vertical"
                  color="divider"
                  flexItem
                  sx={{ mx: 0 }}
                />
                <MUIButtonWithTooltip
                  title="Edit Markdown"
                  onClick={() => {
                    flushFields();
                    // An edit of the source would replace the fields.
                    if (askAboutUnsavedField()) return;
                    changeViewMode('source');
                  }}
                  disabled={viewMode === 'source'}
                >
                  {markDownIcon}
                </MUIButtonWithTooltip>
                <Divider
                  orientation="vertical"
                  color="divider"
                  flexItem
                  sx={{ mx: 0 }}
                />
                {process.env['NODE_ENV'] === 'development' && (
                  <MUIButtonWithTooltip
                    title="Launch CMI5 Player"
                    onClick={() => {
                      if (!saveSlide(true)) return;
                      promptTestInPlayer();
                    }}
                  >
                    <RocketLaunchIcon
                      sx={{
                        color: activeIconColor,
                        fill: activeIconColor,
                      }}
                    />
                  </MUIButtonWithTooltip>
                )}
              </Stack>
            </Stack>
          </Stack>
        </Stack>
      </Box>
    </Box>
  );
};
