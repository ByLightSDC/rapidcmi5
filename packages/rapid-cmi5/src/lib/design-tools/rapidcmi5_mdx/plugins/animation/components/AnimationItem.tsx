import {
  EditorIcon,
  AnimationConfig,
  EntranceEffect,
  ExitEffect,
  AnimationTrigger,
  SelectorMainUi,
  animDeletePortalTargets$,
} from '@rapid-cmi5/ui';
import { ChevronDown } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  Stack,
  Typography,
  IconButton,
  Paper,
  TextField,
  Collapse,
  Box,
} from '@mui/material';

import { usePublisher, useCellValue, useRealm } from '@mdxeditor/gurx';
import { selectedAnimation$, updateAnimation$ } from '../state/animationCells';

const labels: Record<EntranceEffect | ExitEffect | AnimationTrigger, string> = {
  none: 'None',
  fadeIn: 'Fade in',
  appear: 'Appear',
  flyIn: 'Fly in',
  fadeOut: 'Fade out',
  disappear: 'Disappear',
  flyOut: 'Fly out',
  onSlideOpen: 'When the slide opens',
  afterDelay: 'After a delay',
  onPreviousComplete: 'After the previous animation',
};

const choices = (values: (EntranceEffect | ExitEffect | AnimationTrigger)[]) =>
  values.map((value) => ({ value, label: labels[value] }));

const entrances = choices(Object.values(EntranceEffect));
const exits = choices(Object.values(ExitEffect));
const triggers = choices(Object.values(AnimationTrigger));

interface Props {
  animation: AnimationConfig;
}

export function AnimationItem({ animation }: Props) {
  const updateAnim = usePublisher(updateAnimation$);
  const selectedId = useCellValue(selectedAnimation$);
  const selectAnimation = usePublisher(selectedAnimation$);
  const isSelected = selectedId === animation.id;
  const realm = useRealm();

  // Ref for scrolling into view when selected
  const itemRef = useRef<HTMLDivElement>(null);
  // Portal target — the anim directive descriptor renders its Delete button here.
  const deletePortalRef = useRef<HTMLDivElement>(null);

  // Register / unregister the portal target under this animation's directiveId
  // so the matching anim directive (anywhere in the editor) can portal its
  // Delete button here instead of rendering an inline overlay.
  useEffect(() => {
    const directiveId = animation.directiveId;
    if (!directiveId) return;
    const el = deletePortalRef.current;
    if (!el) return;
    const prev = realm.getValue(animDeletePortalTargets$);
    realm.pub(animDeletePortalTargets$, { ...prev, [directiveId]: el });
    return () => {
      const current = realm.getValue(animDeletePortalTargets$);
      if (current[directiveId] !== el) return; // already replaced by another mount
      const { [directiveId]: _removed, ...rest } = current;
      realm.pub(animDeletePortalTargets$, rest);
    };
  }, [realm, animation.directiveId]);

  // Auto-expand when selected, but allow manual control
  const [isExpanded, setIsExpanded] = useState(isSelected);

  // Auto-expand when selection changes from not selected -> selected
  // Auto-collapse when selection changes from selected -> not selected (with debounce)
  const wasSelectedRef = useRef(isSelected);
  const collapseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const wasSelected = wasSelectedRef.current;

    if (isSelected && !wasSelected) {
      // Cancel any pending collapse - selection was restored
      if (collapseTimeoutRef.current) {
        clearTimeout(collapseTimeoutRef.current);
        collapseTimeoutRef.current = null;
      }

      // Expand the item when it becomes selected
      if (!isExpanded) {
        setIsExpanded(true);
      }

      // Scroll into view with smooth animation
      if (itemRef.current) {
        setTimeout(() => {
          itemRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'nearest',
            inline: 'nearest',
          });
        }, 100); // Small delay to allow expansion animation to start
      }
    } else if (!isSelected && wasSelected) {
      // Debounce collapse to allow for selection restoration during markdown re-parse
      collapseTimeoutRef.current = setTimeout(() => {
        setIsExpanded(false);
        collapseTimeoutRef.current = null;
      }, 50); // Short debounce to allow selection restore to cancel
    }
    wasSelectedRef.current = isSelected;

    // Cleanup timeout on unmount
    return () => {
      if (collapseTimeoutRef.current) {
        clearTimeout(collapseTimeoutRef.current);
      }
    };
  }, [isSelected, isExpanded, selectedId, animation.id]);

  const handleEntranceChange = (value: string) => {
    console.log('🎬 Entrance effect change:', value);
    updateAnim({
      id: animation.id,
      updates: { entranceEffect: value as EntranceEffect },
    });
  };

  const handleExitChange = (value: string) => {
    updateAnim({
      id: animation.id,
      updates: { exitEffect: value as ExitEffect },
    });
  };

  const handleTriggerChange = (value: string) => {
    updateAnim({
      id: animation.id,
      updates: { trigger: value as AnimationTrigger },
    });
  };

  const [invalidTime, setInvalidTime] = useState<{
    duration?: string;
    delay?: string;
  }>({});
  const changeTime = (field: 'duration' | 'delay', text: string) => {
    const value = Number(text);
    const min = field === 'duration' ? 0.1 : 0;
    const valid = text !== '' && value >= min && value <= 10;
    setInvalidTime((previous) => ({
      ...previous,
      [field]: valid ? undefined : text,
    }));
    if (valid) updateAnim({ id: animation.id, updates: { [field]: value } });
  };

  const handleToggleExpand = () => {
    setIsExpanded((prev) => !prev);
    // Select this animation when expanding
    if (!isSelected) {
      selectAnimation(animation.id);
    }
  };

  // Prevent Lexical key handlers (tab/enter) from firing when typing in fields
  const handleFieldKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Tab' || event.key === 'Enter') {
      event.stopPropagation();
    }
  };

  // Catch-all for any child control inside the expanded panel
  const handleControlsKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Tab' || event.key === 'Enter') {
      event.stopPropagation();
    }
  };

  // Get primary effect to display in summary
  const primaryEffect =
    animation.entranceEffect && animation.entranceEffect !== EntranceEffect.NONE
      ? animation.entranceEffect
      : animation.exitEffect && animation.exitEffect !== ExitEffect.NONE
        ? animation.exitEffect
        : EntranceEffect.NONE;

  const selectMenuProps = { MenuProps: { sx: { zIndex: 'tooltip' } } };
  const displayLabel = animation.targetLabel?.trim() || 'Animation';

  return (
    <Paper
      ref={itemRef}
      data-animation-id={animation.id}
      elevation={isSelected ? 3 : 1}
      sx={{
        marginBottom: 1,
        borderColor: isSelected ? 'primary.main' : 'divider',
        borderWidth: 1,
        borderStyle: 'solid',
        transition: 'all 0.2s ease',
        '&:hover': {
          elevation: 2,
          borderColor: 'primary.light',
        },
      }}
    >
      <Stack direction="column">
        {/* Compact Header - Always Visible */}
        <Box
          onClick={handleToggleExpand}
          sx={{
            padding: 1.5,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            '&:hover': {
              backgroundColor: 'action.hover',
            },
          }}
        >
          <IconButton
            aria-label={`${animation.order}. ${displayLabel}`}
            aria-expanded={isExpanded}
            size="small"
            sx={{
              transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.2s ease',
            }}
          >
            <EditorIcon as={ChevronDown} small />
          </IconButton>

          <Box sx={{ flex: 1 }}>
            <Typography variant="body2" fontWeight="bold">
              {animation.order}. {displayLabel}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {labels[primaryEffect] ?? primaryEffect} •{' '}
              {labels[animation.trigger] ?? animation.trigger}
            </Typography>
          </Box>
        </Box>

        {/* Expandable Controls */}
        <Collapse in={isExpanded}>
          <Box
            sx={{ padding: 1.5, paddingTop: 0 }}
            onKeyDown={handleControlsKeyDown}
          >
            <Stack direction="column" spacing={1}>
              {/* Entrance Effect Selector */}
              <SelectorMainUi
                label="Entrance"
                value={animation.entranceEffect || EntranceEffect.NONE}
                optionsAlt={entrances}
                onSelect={handleEntranceChange}
                onKeyDown={handleFieldKeyDown}
                SelectProps={selectMenuProps}
                readOnly={false}
                isTransient={true}
              />

              {/* Exit Effect Selector */}
              <SelectorMainUi
                label="Exit"
                value={animation.exitEffect || ExitEffect.NONE}
                optionsAlt={exits}
                onSelect={handleExitChange}
                onKeyDown={handleFieldKeyDown}
                SelectProps={selectMenuProps}
                readOnly={false}
                isTransient={true}
              />

              {/* Trigger Selector */}
              <SelectorMainUi
                label="Trigger"
                value={animation.trigger}
                optionsAlt={triggers}
                onSelect={handleTriggerChange}
                onKeyDown={handleFieldKeyDown}
                SelectProps={selectMenuProps}
                readOnly={false}
                isTransient={true}
              />

              {/* Duration and Delay */}
              <Stack direction="row" spacing={1} sx={{ marginTop: 1 }}>
                <TextField
                  label="Duration (s)"
                  type="number"
                  size="small"
                  value={invalidTime.duration ?? animation.duration}
                  onChange={(event) =>
                    changeTime('duration', event.target.value)
                  }
                  error={invalidTime.duration !== undefined}
                  helperText={
                    invalidTime.duration !== undefined
                      ? 'Enter 0.1 to 10 seconds'
                      : undefined
                  }
                  onKeyDown={handleFieldKeyDown}
                  inputProps={{ min: 0.1, max: 10, step: 0.1 }}
                  sx={{ flex: 1 }}
                />
                <TextField
                  label="Delay (s)"
                  type="number"
                  size="small"
                  value={invalidTime.delay ?? animation.delay}
                  onChange={(event) => changeTime('delay', event.target.value)}
                  error={invalidTime.delay !== undefined}
                  helperText={
                    invalidTime.delay !== undefined
                      ? 'Enter 0 to 10 seconds'
                      : undefined
                  }
                  onKeyDown={handleFieldKeyDown}
                  inputProps={{ min: 0, max: 10, step: 0.1 }}
                  sx={{ flex: 1 }}
                />
              </Stack>

              {/* Portal slot — anim directive editor renders its Delete button here. */}
              <Box
                ref={deletePortalRef}
                sx={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  marginTop: 1,
                }}
              />
            </Stack>
          </Box>
        </Collapse>
      </Stack>
    </Paper>
  );
}
