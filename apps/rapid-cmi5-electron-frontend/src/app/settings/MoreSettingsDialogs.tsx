import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import {
  type AppDispatch,
  forgetTypedAccounts,
} from '@rapid-cmi5/react-editor';
import {
  ModalDialog,
  resetPersistance,
  type CommonAppModalState,
} from '@rapid-cmi5/ui';
import CertificateManagerModal, {
  configureCertsModalId,
} from '../shared/modals/CertificateManagerModal';
import JsonFileEditorModal from '../shared/modals/JsonFileEditorModal';

export const clearStoragePromptModalId = 'reset-persistence';
export const configureCmi5CFGModalId = 'configureCmi5CFGModalId';

/**
 * The dialogs that the gear menu and the More settings section both open. The
 * type of the modal says which one shows, and any other type shows none.
 */
export function MoreSettingsDialogs({
  modalObj,
  playerConfig,
  unsavedText = false,
  onClose,
}: {
  modalObj: CommonAppModalState;
  /** What the configuration file of the player holds, read before its dialog opens. */
  playerConfig: Record<string, unknown>;
  /** Clear Data then also says what happens to the text that is not saved. */
  unsavedText?: boolean;
  onClose: () => void;
}) {
  return (
    <>
      {modalObj.type === clearStoragePromptModalId && (
        <ClearDataDialog unsavedText={unsavedText} onClose={onClose} />
      )}

      {modalObj.type === configureCertsModalId && (
        <CertificateManagerModal
          modalObj={modalObj}
          handleCloseModal={onClose}
        />
      )}

      {modalObj.type === configureCmi5CFGModalId && (
        <JsonFileEditorModal
          modalId={configureCmi5CFGModalId}
          modalObj={modalObj}
          title="CMI5 Player Config"
          filename="cfg.json"
          initialJson={playerConfig}
          handleCloseModal={onClose}
          handleSaveJson={(text) => {
            window.fsApi.writePlayerConfig(text);
          }}
        />
      )}
    </>
  );
}

function ClearDataDialog({
  unsavedText,
  onClose,
}: {
  unsavedText: boolean;
  onClose: () => void;
}) {
  const dispatch: AppDispatch = useDispatch();
  const navigate = useNavigate();

  const handleClearStorage = (buttonIndex: number) => {
    if (buttonIndex === 1) {
      forgetTypedAccounts();
      dispatch(resetPersistance());
      navigate('/');
    }
    onClose();
  };

  return (
    <ModalDialog
      testId={clearStoragePromptModalId}
      buttons={['Cancel', 'Clear Data']}
      dialogProps={{ open: true }}
      message={
        'This action will reset all app data including settings and form data.' +
        (unsavedText
          ? ' Your unsaved text stays open, but it is still not saved.'
          : '')
      }
      title="Clear Data"
      handleAction={handleClearStorage}
      maxWidth="xs"
    />
  );
}
