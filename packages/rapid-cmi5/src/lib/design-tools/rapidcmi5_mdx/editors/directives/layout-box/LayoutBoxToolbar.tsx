import { EditorIcon, BlockTools } from '@rapid-cmi5/ui';
import {
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignStartHorizontal,
  Ban,
} from 'lucide-react';
import { readOnly$ } from '@mdxeditor/editor';
import { useCellValues } from '@mdxeditor/gurx';
import { tooltipStyle } from '../../../styles/styles';

// MUI
import { Tooltip } from '@mui/material';
import IconButton from '@mui/material/IconButton';
import SettingsIconButton from '../../components/SettingsIconButton';
import DeleteIconButton from '../../components/DeleteIconButton';

interface AlignmentToolbarProps {
  handleJustificationChange: (justification: string) => void;
  handleAlignmentChange: (alignment: string) => void;
  handleClearLayout: () => void;
  onDelete: () => void;
  onOpenStyleDialog?: () => void;
}

/**
 * Displays buttons for choosing an alignment of:
 *  - Left (flex-start)
 *  - Center (center)
 *  - Right (flex-end)
 *
 * @constructor
 */
export function LayoutBoxToolbar({
  handleJustificationChange,
  handleAlignmentChange,
  handleClearLayout,
  onDelete,
  onOpenStyleDialog,
}: AlignmentToolbarProps): JSX.Element {
  const [readOnly] = useCellValues(readOnly$);

  return (
    <BlockTools sx={{ zIndex: 9999, top: -33 }}>
      <IconButton
        aria-label="left"
        disabled={readOnly}
        onClick={(e) => {
          handleJustificationChange('flex-start');
        }}
      >
        <Tooltip arrow title={`Align Left`} {...tooltipStyle}>
          <EditorIcon
            as={AlignEndHorizontal}
            small
            sx={{ transform: 'rotate(90deg)' }}
          />
        </Tooltip>
      </IconButton>

      <IconButton
        aria-label="center"
        disabled={readOnly}
        onClick={(e) => {
          handleJustificationChange('center');
        }}
      >
        <Tooltip arrow title={`Align Center`} {...tooltipStyle}>
          <EditorIcon
            as={AlignCenterHorizontal}
            small
            sx={{ transform: 'rotate(90deg)' }}
          />
        </Tooltip>
      </IconButton>

      <IconButton
        aria-label="right"
        disabled={readOnly}
        onClick={(e) => {
          handleJustificationChange('flex-end');
        }}
      >
        <Tooltip arrow title={`Align Right`} {...tooltipStyle}>
          <EditorIcon
            as={AlignStartHorizontal}
            small
            sx={{ transform: 'rotate(90deg)' }}
          />
        </Tooltip>
      </IconButton>
      <SettingsIconButton
        tooltipText="Edit Layout"
        onConfigure={() => onOpenStyleDialog?.()}
      />
      <IconButton
        aria-label="clear"
        disabled={readOnly}
        onClick={(e) => {
          handleClearLayout();
        }}
      >
        <Tooltip arrow title={`Clear Layout (Keep Content)`} {...tooltipStyle}>
          <EditorIcon as={Ban} small />
        </Tooltip>
      </IconButton>

      <DeleteIconButton
        tooltipText="Delete Layout Box"
        onDelete={() => {
          onDelete();
        }}
      />
    </BlockTools>
  );
}
