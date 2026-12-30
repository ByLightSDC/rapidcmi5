import React, { useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { BlockPropertiesContext } from '../../components/BlockProperties';
import {
  Box,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import ModalDialog from '../../../../modals/ModalDialog';
import { propertiesLayout } from '../../../../styles/theme/workspace';

/**
 * The sentinel value meaning "inherit from lesson theme" (no block-level override).
 * Stored as undefined on the directive attribute; this local constant is only used
 * inside the form for the toggle state.
 */
export const BLOCK_WIDTH_INHERIT = 'inherit' as const;
export type BlockWidthValue = ContentWidthEnum | typeof BLOCK_WIDTH_INHERIT;

const descriptions: Record<BlockWidthValue, string> = {
  [BLOCK_WIDTH_INHERIT]: 'Use lesson-level content width setting',
  [ContentWidthEnum.None]: 'No width constraint (full editor width)',
  [ContentWidthEnum.Small]: 'Narrow content area (55% of available width)',
  [ContentWidthEnum.Medium]: 'Standard content area (75% of available width)',
  [ContentWidthEnum.Large]: 'Full width content area',
};

export function BlockWidthControl({
  value,
  onChange,
}: {
  value: BlockWidthValue;
  onChange: (value: BlockWidthValue) => void;
}) {
  return (
    <Box>
      <ToggleButtonGroup
        value={value}
        exclusive
        aria-label="Content width"
        onChange={(_, next: BlockWidthValue | null) => {
          if (next !== null) onChange(next);
        }}
        size="small"
        fullWidth
      >
        <ToggleButton value={BLOCK_WIDTH_INHERIT}>Lesson</ToggleButton>
        <ToggleButton value={ContentWidthEnum.None}>None</ToggleButton>
        <ToggleButton value={ContentWidthEnum.Small}>S</ToggleButton>
        <ToggleButton value={ContentWidthEnum.Medium}>M</ToggleButton>
        <ToggleButton value={ContentWidthEnum.Large}>L</ToggleButton>
      </ToggleButtonGroup>
      <Typography variant="body2" sx={{ mt: 0.5 }}>
        {descriptions[value]}
      </Typography>
    </Box>
  );
}

interface BlockAppearanceFormProps {
  blockKey?: string;
  open: boolean;
  /** Current block-level contentWidth attribute value, or undefined when inheriting. */
  currentContentWidth: ContentWidthEnum | undefined;
  onClose: () => void;
  onSave: (contentWidth: ContentWidthEnum | undefined) => void;
}

/**
 * Lightweight dialog for overriding content width at the block level.
 * Used by Tabs, Accordion, Grid, and Admonitions editors.
 *
 * Selecting "Lesson" clears the block override and inherits from the lesson theme.
 * Selecting None/S/M/L sets an explicit block-level width that overrides the lesson.
 */
export const BlockAppearanceForm: React.FC<BlockAppearanceFormProps> = ({
  blockKey,
  open,
  currentContentWidth,
  onClose,
  onSave,
}) => {
  const pane = useContext(BlockPropertiesContext);
  const target = pane?.selected === blockKey ? pane?.target : null;

  const [draft, setValue] = useState<BlockWidthValue>(
    currentContentWidth ?? BLOCK_WIDTH_INHERIT,
  );

  const value = open ? draft : (currentContentWidth ?? BLOCK_WIDTH_INHERIT);
  // Only the standalone dialog keeps a draft.
  React.useEffect(() => {
    setValue(currentContentWidth ?? BLOCK_WIDTH_INHERIT);
  }, [open, currentContentWidth]);

  const handleSave = () => {
    onSave(value === BLOCK_WIDTH_INHERIT ? undefined : value);
    onClose();
  };

  if (!open && !target) return null;
  const controls = (
    <Box sx={{ mt: 1 }}>
      <Typography
        variant="subtitle2"
        sx={{
          mb: 1,
          ...(open ? { fontWeight: 'bold' } : propertiesLayout.fieldLabel),
        }}
      >
        {open ? 'Content Width' : 'Content width'}
      </Typography>
      <BlockWidthControl
        value={value}
        onChange={(next) => {
          if (open) setValue(next);
          else onSave(next === BLOCK_WIDTH_INHERIT ? undefined : next);
        }}
      />
    </Box>
  );
  if (target && !open) return createPortal(controls, target);
  return (
    <ModalDialog
      inset
      title="Block Appearance"
      maxWidth="xs"
      dialogProps={{ open, onClose, fullWidth: true }}
      buttons={['Cancel', 'Apply']}
      handleAction={(index) => {
        if (index === 1) handleSave();
        else {
          setValue(currentContentWidth ?? BLOCK_WIDTH_INHERIT);
          onClose();
        }
      }}
    >
      {controls}
    </ModalDialog>
  );
};
