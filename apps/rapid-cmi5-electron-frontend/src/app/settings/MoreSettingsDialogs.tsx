import { useState } from 'react';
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
import { AddressReview } from './AddressReview';
import {
  type ChangedAddress,
  changedPlayerAddresses,
  playerConfigProblem,
} from './settingsChecks';

export const clearStoragePromptModalId = 'reset-persistence';
export const configureCmi5CFGModalId = 'configureCmi5CFGModalId';

/**
 * The dialogs that the More settings section opens. The type of the modal says
 * which one shows, and any other type shows none.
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
        <PlayerConfigDialog
          modalObj={modalObj}
          playerConfig={playerConfig}
          onClose={onClose}
        />
      )}
    </>
  );
}

/** Edits the configuration file of the player, and asks before addresses change. */
function PlayerConfigDialog({
  modalObj,
  playerConfig,
  onClose,
}: {
  modalObj: CommonAppModalState;
  playerConfig: Record<string, unknown>;
  onClose: () => void;
}) {
  const [saved, setSaved] = useState<unknown>(playerConfig);
  const [review, setReview] = useState<{
    addresses: ChangedAddress[];
    answer: (isAgreed: boolean) => void;
  }>();

  const save = async (text: string) => {
    const next: unknown = JSON.parse(text);
    const addresses = changedPlayerAddresses(next, saved);
    if (addresses.length) {
      const isAgreed = await new Promise<boolean>((answer) =>
        setReview({ addresses, answer }),
      );
      setReview(undefined);
      if (!isAgreed) return false;
    }
    await window.fsApi.writePlayerConfig(text);
    setSaved(next);
    return true;
  };

  return (
    <>
      <JsonFileEditorModal
        modalId={configureCmi5CFGModalId}
        modalObj={modalObj}
        title="cmi5 Player Config"
        filename="cfg.json"
        initialJson={playerConfig}
        handleCloseModal={onClose}
        findProblem={(text) => playerConfigProblem(text, saved)}
        handleSaveJson={save}
      />
      {review && (
        <AddressReview
          message="Courses that you export from now on use these addresses."
          addresses={review.addresses}
          onCancel={() => review.answer(false)}
          onConfirm={() => review.answer(true)}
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
        'RapidCMI5 forgets the Git sign-ins you entered since it was opened, and goes back to the start screen. Your projects, settings and saved sign-ins are kept.' +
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
