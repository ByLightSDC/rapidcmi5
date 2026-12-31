import React, {
  useCallback,
  useContext,
  useImperativeHandle,
  useRef,
  useEffect,
  useState,
} from 'react';
import { writeOutFrontmatter } from '../plugins/animation/visitors/LexicalAnimationExport';
import { createPortal, flushSync } from 'react-dom';
import {
  readOnly$,
  activeEditor$,
  usePublisher,
  markdown$,
  setMarkdown$,
  markdownProcessingError$,
  viewMode$,
  useCellValue,
  useRealm,
  useCellValues,
} from '@mdxeditor/editor';
import {
  $createRangeSelectionFromDom,
  $getNodeByKey,
  $setSelection,
  CLEAR_HISTORY_COMMAND,
  SKIP_SCROLL_INTO_VIEW_TAG,
  getNearestEditorFromDOMNode,
} from 'lexical';
import { Box, Divider, Popover, Stack, Typography } from '@mui/material';
import {
  ArrowLeft,
  Ellipsis,
  FileCode2,
  List,
  Maximize2,
  Minimize2,
  Rocket,
  SlidersHorizontal,
} from 'lucide-react';
import { useSelector } from 'react-redux';
import { useWorkspacePanels } from '../../../app/WorkspacePanels';
import { useToolbarLayout } from './useToolbarLayout';
import { useMarkdownPaste } from './useMarkdownPaste';
import { useRC5Prompts } from '../../../state/dialogs/useRC5Prompts';
import { ExportButton } from './components/ExportButton';
import { HeaderActions } from './components/HeaderActions';
import { LessonStyleButton } from './components/LessonStyleButton';
import { BlockTypeSelect } from './components/BlockTypeSelect';
import { InsertAnimation } from './components/InsertAnimation';
import { InsertBlockMenu } from './components/InsertBlockMenu';
import { SelectionTools } from './components/SelectionTools';
import { InsertLink } from './components/InsertLink';
import { ColorTextSplitButton } from './components/ColorTextSplitButton';
import { HighlightSplitButton } from './components/HighlightSplitButton';
import { LanguageSpanButton } from './components/LanguageSpanButton';
import { TextFxButton, useTextFxRefresh } from './components/TextFxButton';
import { BoldItalicUnderlineToggles } from './components/BoldItalicUnderlineToggles';
import { ListsToggle } from './components/ListsToggle';
import { UndoRedo } from './components/UndoRedo';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useAskBeforeUnload } from '../../../services/storage/useAskBeforeUnload';
import { registerUnsavedText } from '../../../services/storage/unsavedText';
import { RC5Context } from '../../../state/course/RC5Context';

import {
  commentPreview$,
  editorInPlayback$,
  courseTheme$,
  CONTENT_UPDATED_COMMAND,
  controlSizes,
  editorBar,
  menuLayout,
  ToolButton,
  ToolbarButton,
  flushPendingFields,
  getFieldDrafts,
  getOpenFieldNames,
  hasUnsavedFieldDrafts,
  leaveOutClosedFields,
  useHasFieldDrafts,
  useCoursePresentation,
} from '@rapid-cmi5/ui';

import {
  displayData,
  openSlideMark,
} from '../../../state/store/courseBuilderReducer';
import { SlideMenu } from '../menu/SlideMenu';
/** What the page asks of the fields of the open slide before leaving it. */
export type SlideFields = {
  /** Writes waiting changes into the slide. */
  flush: () => void;
  /** Names the open fields with a change that the slide does not hold. */
  getUnsavedNames: () => (string | undefined)[];
};

/** The slide editors stay mounted, but a learner activity replaces its form. */
function rememberCursor(root: HTMLElement | null) {
  const field = document.activeElement;
  if (
    root?.contains(field) &&
    (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement)
  ) {
    const block = field.closest('[data-lexical-decorator]');
    const { name, selectionStart, selectionEnd } = field;
    if (!block || !name || selectionStart === null || selectionEnd === null)
      return;
    return () => {
      if (!block.isConnected) return;
      // A form can mount its title before the question that held the cursor.
      const restore = () => {
        const input = Array.from(
          block.querySelectorAll('input, textarea'),
        ).find((element) => element.getAttribute('name') === name);
        if (
          !(
            input instanceof HTMLTextAreaElement ||
            input instanceof HTMLInputElement
          ) ||
          input.selectionStart === null
        )
          return false;
        input.focus({ preventScroll: true });
        input.setSelectionRange(selectionStart, selectionEnd);
        return true;
      };
      if (restore()) return;
      const observer = new MutationObserver(() => {
        if (document.activeElement !== document.body || restore())
          observer.disconnect();
      });
      observer.observe(block, { childList: true, subtree: true });
      return () => observer.disconnect();
    };
  }
  const selection = document.getSelection();
  const anchor = selection?.anchorNode;
  if (
    !selection ||
    !anchor ||
    !root?.contains(anchor) ||
    !root.contains(selection.focusNode)
  )
    return;
  const target = (
    anchor instanceof Element ? anchor : anchor.parentElement
  )?.closest<HTMLElement>('[contenteditable=true]');
  if (!target) return;
  const editor = getNearestEditorFromDOMNode(target);
  if (editor?.getRootElement() === target) {
    const cursor = editor.read(() =>
      $createRangeSelectionFromDom(selection, editor),
    );
    return () => {
      if (cursor && anchor.isConnected && editor.isEditable()) {
        // Reloading the slide can replace its nodes under the same editor root.
        editor.update(
          () => {
            if (
              !$getNodeByKey(cursor.anchor.key) ||
              !$getNodeByKey(cursor.focus.key)
            )
              return;
            target.focus({ preventScroll: true });
            $setSelection(cursor.clone());
          },
          { discrete: true, tag: SKIP_SCROLL_INTO_VIEW_TAG },
        );
      }
    };
  }
  // CodeMirror keeps its own cursor and enables input after the mode change.
  return () => {
    const frame = requestAnimationFrame(() => {
      if (target.isConnected && document.activeElement === document.body)
        target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  };
}

/**
 * A toolbar component that includes all toolbar components.
 * Notice that some of the buttons will work only if you have the corresponding plugin enabled, so you should use it only for testing purposes.
 * You'll probably want to create your own toolbar component that includes only the buttons that you need.
 * @group Toolbar Components
 */
export const RapidCmi5Toolbar = ({
  slideFieldsRef,
  onPlaybackChange,
}: {
  onPlaybackChange?: (playing: boolean) => void;
  slideFieldsRef?: React.Ref<SlideFields>;
}) => {
  const changeViewMode = usePublisher(viewMode$);
  const { askAboutUnsavedField, getMarkdownData, saveSlide } =
    useContext(RC5Context);
  const { rc5Theme } = useCoursePresentation();
  const realm = useRealm();
  const content = useSelector(displayData);
  const slideMark = useSelector(openSlideMark);
  const [editor] = useLexicalComposerContext();
  useAskBeforeUnload(useHasFieldDrafts(editor));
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

  const setPlayback = useCallback(
    (playing: boolean) => {
      onPlaybackChange?.(playing);
      realm.pub(readOnly$, playing);
      realm.pub(editorInPlayback$, playing);
    },
    [onPlaybackChange, realm],
  );

  useEffect(() => {
    setPlayback(false);
    changeViewMode('rich-text');
  }, [changeViewMode, setPlayback]);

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

  useTextFxRefresh();
  const panels = useWorkspacePanels();
  const { marker, row, width, compact } = useToolbarLayout(
    panels?.toolbar,
    panels?.headerActions,
  );
  const { promptTestInPlayer } = useRC5Prompts();
  const [more, setMore] = useState<HTMLElement | null>(null);
  const close = () => setMore(null);
  const active = useCellValue(activeEditor$);
  const finishFormatting = () => {
    close();
    active?.focus();
  };
  const writing = viewMode === 'rich-text' && !isPlayback;
  const [readOnly, commentPreview] = useCellValues(readOnly$, commentPreview$);
  const editing = writing && !hasImportError;
  useMarkdownPaste(editing);
  const playing = viewMode === 'rich-text' && isPlayback;
  const restoreCursor = useRef<ReturnType<typeof rememberCursor>>();
  useEffect(() => {
    restoreCursor.current = undefined;
  }, [slideMark]);
  useEffect(() => {
    if (isPlayback || readOnly || !restoreCursor.current) return;
    const restore = restoreCursor.current;
    restoreCursor.current = undefined;
    return restore();
  }, [isPlayback, readOnly, slideMark]);

  const preview = () => {
    flushFields();
    if (askAboutUnsavedField()) return;
    const root = editor.getRootElement();
    if (editing) restoreCursor.current = rememberCursor(root);
    changeViewMode('rich-text');
    const wrapper = root?.parentElement;
    if (
      wrapper &&
      !wrapper.hasAttribute('contenteditable') &&
      root.querySelector('table')
    ) {
      // Chromium lays out each nested field as it loses its last editable
      // ancestor. Keep one until the fields are locked, before the view changes.
      wrapper.contentEditable = 'true';
      try {
        flushSync(() => editor.setEditable(false));
      } finally {
        wrapper.removeAttribute('contenteditable');
      }
    }
    setPlayback(true);
  };
  const richText = () => {
    flushFields();
    // Enable the fields together before the table adds its editing controls.
    if (isPlayback && editor.getRootElement()?.querySelector('table'))
      flushSync(() => editor.setEditable(true));
    changeViewMode('rich-text');
    setPlayback(false);
  };
  const source = () => {
    flushFields();
    if (askAboutUnsavedField()) return;
    // A save can remove an empty list from the header. Show the written
    // text only when doing so leaves every edit since that save intact.
    const shown = realm.getValue(markdown$);
    if (content !== shown && writeOutFrontmatter(shown) === content)
      realm.pub(setMarkdown$, content);
    changeViewMode('source');
  };

  const header = (
    <HeaderActions preview={preview} compact={compact} playing={playing} />
  );
  const full = width >= editorBar.showLabels;
  const showBlock = width >= editorBar.showBlockType;
  const showText = width >= editorBar.showFormatting;
  const showLists = width >= editorBar.showLists;
  const small = width < editorBar.showInsertLabel;
  const format = (
    <>
      <BoldItalicUnderlineToggles />
      <HighlightSplitButton
        onDismiss={!showText ? finishFormatting : undefined}
      />
      <InsertLink />
    </>
  );
  const right = panels && (
    <>
      <ToolbarButton
        Icon={panels.focus.open ? Minimize2 : Maximize2}
        label={panels.focus.open ? 'Exit focus' : 'Focus'}
        pressed={panels.focus.open}
        onClick={panels.focus.toggle}
        iconOnly={!full}
      >
        {panels.focus.open ? 'Exit focus' : 'Focus'}
      </ToolbarButton>
      {editing && !readOnly && !commentPreview && !panels.focus.open && (
        <ToolbarButton
          Icon={SlidersHorizontal}
          label="Properties"
          data-panel-toggle
          pressed={panels.properties.open}
          onClick={panels.properties.toggle}
          iconOnly={!full}
        >
          Properties
        </ToolbarButton>
      )}
      {!panels.focus.open && (
        <ToolButton
          Icon={List}
          label="On this slide"
          data-panel-toggle
          pressed={panels.contents.open}
          onClick={panels.contents.toggle}
        />
      )}
    </>
  );
  const separator = (
    <Divider
      orientation="vertical"
      sx={{
        height: editorBar.separatorHeight,
        mx: full ? editorBar.separatorInset + 'px' : 0.25,
      }}
    />
  );
  const markdown = (
    <ToolButton
      Icon={FileCode2}
      label="Edit Markdown"
      disabled={viewMode === 'source'}
      onClick={source}
    />
  );
  const bar = (
    <Stack
      ref={row}
      direction="row"
      role="toolbar"
      aria-label="Slide tools"
      alignItems="center"
      sx={{
        width: '100%',
        minHeight: editorBar.height,
        '& [data-panel-toggle][aria-pressed="true"]': {
          backgroundColor: 'var(--rc-tint)',
        },
        '& button > svg.lucide': {
          width: controlSizes.toolbarIcon,
          height: controlSizes.toolbarIcon,
          strokeWidth: controlSizes.stroke,
        },
        '& .MuiIconButton-root': {
          fontSize: controlSizes.text,
          fontWeight: 500,
        },
        '& .MuiButton-root': {
          gap: controlSizes.buttonGap + 'px',
          paddingInline: small ? 0 : editorBar.controlInset + 'px',
        },
        flex: 'none',
        paddingInline: full ? `${editorBar.inset}px` : 1,
        gap: full ? `${editorBar.gap}px` : 0,
        bgcolor: 'var(--rc-panel)',
        borderBottom: 1,
        borderColor: 'var(--rc-seam)',
      }}
    >
      {editing && (
        <>
          <InsertBlockMenu compact={small} />
          {separator}
        </>
      )}
      {!writing && (
        <ToolbarButton
          Icon={ArrowLeft}
          label="Back to editor"
          iconOnly={small}
          onClick={richText}
        >
          Back to editor
        </ToolbarButton>
      )}
      <Box sx={{ display: hasImportError || playing ? 'none' : 'contents' }}>
        <UndoRedo />
      </Box>
      {editing && (
        <>
          {showBlock && (
            <>
              {separator}
              <BlockTypeSelect
                minWidth={
                  full ? editorBar.blockWidth : editorBar.compactBlockWidth
                }
              />
            </>
          )}
          {showText && (
            <>
              {separator}
              {format}
            </>
          )}
          {showLists && (
            <>
              {separator}
              <ListsToggle />
            </>
          )}
        </>
      )}
      {!playing && (
        <ToolButton
          Icon={Ellipsis}
          label="More formatting and Markdown"
          aria-haspopup="dialog"
          aria-expanded={Boolean(more)}
          onClick={(event) => setMore(event.currentTarget)}
        />
      )}
      {!playing && more && (
        <Popover
          open
          anchorEl={more}
          transitionDuration={0}
          onClose={() => {
            close();
            more.focus();
          }}
          disableRestoreFocus
          disableEnforceFocus
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          slotProps={{
            paper: {
              role: 'dialog',
              'aria-label': 'More slide tools',
              sx: { ...menuLayout.paper, padding: menuLayout.padding },
            },
          }}
        >
          {editing && (
            <>
              <Typography variant="overline">Text formatting</Typography>
              <Stack
                direction="row"
                flexWrap="wrap"
                alignItems="center"
                onClick={(event) => {
                  // Clicks inside a nested picker also bubble through this stack.
                  if (
                    event.target instanceof Element &&
                    event.currentTarget.contains(event.target) &&
                    event.target.closest('button:not([aria-haspopup])')
                  )
                    finishFormatting();
                }}
              >
                {!showBlock && <BlockTypeSelect />}
                {!showText && format}
                {!showLists && <ListsToggle />}
                <BoldItalicUnderlineToggles extended />
                <ColorTextSplitButton onDismiss={finishFormatting} />
                <TextFxButton onDismiss={finishFormatting} />
                <LanguageSpanButton onDismiss={finishFormatting} />
                <ListsToggle task />
              </Stack>
              <Divider sx={{ my: 1 }} />
            </>
          )}
          <Stack onClick={close} spacing={0.5}>
            <Stack direction="row" flexWrap="wrap">
              <SlideMenu />
              {markdown}
              {editing && <InsertAnimation />}
              {writing && <LessonStyleButton />}
              {small && right}
            </Stack>
            {process.env['NODE_ENV'] === 'development' && (
              <ToolbarButton
                Icon={Rocket}
                label="Test in Player"
                onClick={() => {
                  if (saveSlide(true)) promptTestInPlayer();
                }}
              >
                Test in Player
              </ToolbarButton>
            )}
          </Stack>
        </Popover>
      )}
      <Box sx={{ flex: 1 }} />
      {(!small || playing) && right}
    </Stack>
  );
  return (
    <>
      <div ref={marker} />
      {editing && <SelectionTools />}
      {panels ? (
        panels.headerActions && createPortal(header, panels.headerActions)
      ) : (
        <>
          {header}
          <ExportButton />
        </>
      )}
      {panels ? panels.toolbar && createPortal(bar, panels.toolbar) : bar}
    </>
  );
};
