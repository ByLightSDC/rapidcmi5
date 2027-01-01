import {
  activity,
  toolDrawer,
  toolPaper,
  ActivityTable,
  EditorIcon,
  ButtonInfoField,
  drawerHeaderStyles,
  drawerHeaderVariant,
} from '@rapid-cmi5/ui';
import { Layers, Pin, PinOff, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  alpha,
  Drawer,
  IconButton,
  Stack,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material';

import { useDrawerAutoHide } from './useDrawerAutoHide';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  SELECTION_CHANGE_COMMAND,
  COMMAND_PRIORITY_LOW,
  $getSelection,
  $isRangeSelection,
} from 'lexical';
import { useCellValue, useCellValues, usePublisher } from '@mdxeditor/gurx';

import { drawerMode$, DRAWER_TYPE, blockShowSeq$ } from './drawers';

import { InsertList } from './InsertList';
import { activityGuide } from '../../constants/toolbar';
import { activeEditor$, markdownProcessingError$ } from '@mdxeditor/editor';
import { mergeRegister } from '@lexical/utils';
import {
  insertNoCursorMessage,
  insertNoSelectionMessage,
  insertSelectionInstructions,
  selectionRangeError,
} from '../constants';

/**
 * Blocks Library
 * Insert menu for admonitions, activities, and special block objects
 */
export function BlockLibraryDrawer() {
  useLexicalComposerContext(); // Ensures we are inside a Lexical editor context
  const [activeEditor, importError] = useCellValues(
    activeEditor$,
    markdownProcessingError$,
  );
  const showSeq = useCellValue(blockShowSeq$);
  const drawerMode = useCellValue(drawerMode$);
  const changeViewMode = usePublisher(drawerMode$);
  const [isInsertAllowed, setIsInsertAllowed] = useState<boolean>(false);
  const [insertMessage, setInsertMessage] = useState<string | null>(
    insertNoCursorMessage,
  );

  const searchRef = useRef<HTMLInputElement>(null);
  const shownSeqRef = useRef(showSeq);
  const theme = useTheme();

  // Blocks inserted while the slide failed to import would be lost, so the
  // drawer stays closed until the import error is gone.
  const isOpen = useMemo(() => {
    return drawerMode === DRAWER_TYPE.BLOCK && importError === null;
  }, [drawerMode, importError]);

  const handleClose = () => {
    changeViewMode(DRAWER_TYPE.NONE);
  };

  const {
    autoHide,
    toggleAutoHide,
    handleMouseEnter,
    handleMouseLeave,
    effectiveOpen,
  } = useDrawerAutoHide('block', isOpen, showSeq);

  // The search takes the focus when the author asks for the library. A drawer
  // that returns after an import error leaves the focus where it is. With
  // auto-hide on, the drawer shows one update after the request, and a hidden
  // field would refuse the focus.
  useEffect(() => {
    if (isOpen && !effectiveOpen) return;
    if (isOpen && showSeq > shownSeqRef.current) {
      // The drawer still slides in, and scrolling to it would shift the page.
      searchRef.current?.focus({ preventScroll: true });
      searchRef.current?.select();
    }
    shownSeqRef.current = showSeq;
  }, [isOpen, effectiveOpen, showSeq]);

  /**
   * Listen for selection changes to determine if block insertion is allowed and to set appropriate messages.
   */
  useEffect(() => {
    if (!activeEditor) {
      return;
    }

    const unregister = mergeRegister(
      activeEditor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          const selection = $getSelection();
          if (selection === null) {
            setInsertMessage(insertNoCursorMessage);
          }
          if (!$isRangeSelection(selection)) {
            setInsertMessage(selectionRangeError);
            setIsInsertAllowed(false);
            return false;
          }
          if (selection.isCollapsed()) {
            setIsInsertAllowed(true);
            setInsertMessage(null);
            return true;
          } else {
            setIsInsertAllowed(false);
            setInsertMessage(insertNoSelectionMessage);
            return false; //no applying quote to selection
          }
        },
        COMMAND_PRIORITY_LOW,
      ),
    );

    return () => {
      unregister();
    };
  }, [activeEditor]);

  return (
    <Drawer
      data-library-open={effectiveOpen || undefined}
      anchor="right"
      open={effectiveOpen}
      variant="persistent" // Stay open while user clicks elsewhere
      onClose={handleClose}
      sx={toolDrawer(effectiveOpen)}
      PaperProps={{
        onMouseEnter: handleMouseEnter,
        onMouseLeave: handleMouseLeave,
        sx: { ...toolPaper, overflowY: 'hidden' },
      }}
    >
      <Stack
        id="block-library"
        direction="column"
        sx={{ height: '100%' }}
        spacing={0}
      >
        {/* Header */}
        <Stack
          direction="row"
          sx={{
            alignItems: 'center',
            padding: 2,
            background: alpha(theme.palette.primary.main, 0.15),
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <EditorIcon as={Layers} sx={{ color: 'primary.main' }} />

          <Typography variant={drawerHeaderVariant} sx={drawerHeaderStyles}>
            Block Library
          </Typography>
          <Tooltip
            title={
              autoHide
                ? 'Auto-hide on (click to pin)'
                : 'Auto-hide off (click to enable)'
            }
          >
            <IconButton
              onClick={toggleAutoHide}
              aria-label={autoHide ? 'Disable auto-hide' : 'Enable auto-hide'}
              size="small"
              sx={{ color: autoHide ? 'primary.main' : 'text.disabled' }}
            >
              {autoHide ? (
                <EditorIcon as={PinOff} small />
              ) : (
                <EditorIcon as={Pin} small />
              )}
            </IconButton>
          </Tooltip>
          <IconButton onClick={handleClose} aria-label="Close Block Library">
            <EditorIcon as={X} />
          </IconButton>
        </Stack>
        <Alert
          severity={isInsertAllowed ? 'info' : 'warning'}
          sx={{ mx: 2, mt: 2 }}
        >
          {isInsertAllowed ? insertSelectionInstructions : insertMessage}
        </Alert>
        <InsertList
          searchRef={searchRef}
          onClose={() => {
            handleClose();
            activeEditor?.focus();
          }}
          help={
            <ButtonInfoField
              alertSxProps={{
                maxWidth: activity.descriptionWidth,
              }}
              popperPlacement="auto-end"
              message={<ActivityHelp />}
              triggerOnClick={true}
            />
          }
        />
      </Stack>
    </Drawer>
  );
}

function ActivityHelp() {
  return (
    <ActivityTable>
      <colgroup>
        <col />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th>Activity</th>
          <th>Description</th>
        </tr>
      </thead>
      <tbody>
        {activityGuide.map(({ icon, label, description }) => (
          <tr key={label}>
            <td>
              <EditorIcon as={icon} aria-hidden />
              {label}
            </td>
            <td>{description}</td>
          </tr>
        ))}
      </tbody>
    </ActivityTable>
  );
}
