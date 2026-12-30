import { Lightbulb } from 'lucide-react';
import { blockLayout } from '../../../../styles/theme/blocks';
import { LayoutChooser, LayoutThumbnail } from '../shared/LayoutChooser';
import ModalDialog from '../../../../modals/ModalDialog';
import { useCallback, useState } from 'react';
import { STATEMENT_PRESETS } from './constants';
import { StatementPreset } from './types';

/**
 * Modal dialog for configuring a statements block.
 *
 * Allows the user to select a layout preset.
 * Passes the chosen preset back via `handleSubmit`.
 *
 * @param currentPreset - The active preset to pre-select in the layout picker.
 * @param handleCancel - Called when the user dismisses the dialog without saving.
 * @param handleSubmit - Called with the chosen preset on confirm.
 */
export const StatementsSettings = ({
  currentPreset,
  handleCancel,
  handleSubmit,
}: {
  currentPreset?: StatementPreset;
  handleCancel: () => void;
  handleSubmit: (preset: StatementPreset) => void;
}) => {
  const [selectedPreset, setSelectedPreset] = useState<StatementPreset>(
    currentPreset ??
      STATEMENT_PRESETS.find((item) => item.id === '5') ??
      STATEMENT_PRESETS[0],
  );

  const handleApply = useCallback(() => {
    handleSubmit(selectedPreset);
  }, [handleSubmit, selectedPreset]);

  return (
    <ModalDialog
      compact
      onDismiss={handleCancel}
      title="Statement layout"
      inset
      buttons={['Cancel', 'Apply']}
      dialogProps={{
        open: true,
      }}
      handleAction={(index: number) => {
        if (index === 0) {
          handleCancel();
        } else {
          handleApply();
        }
      }}
    >
      <LayoutChooser
        presets={STATEMENT_PRESETS}
        selected={selectedPreset}
        onSelect={setSelectedPreset}
        preview={(preset) =>
          preset.id === '5' ? (
            <Lightbulb size={blockLayout.quote.icon} />
          ) : (
            <LayoutThumbnail
              width={preset.thumbnailWidth}
              height={preset.thumbnailHeight}
              src={`./assets/images/statement_preset_${preset.id}.png`}
              alt=""
            />
          )
        }
      />
    </ModalDialog>
  );
};

export default StatementsSettings;
