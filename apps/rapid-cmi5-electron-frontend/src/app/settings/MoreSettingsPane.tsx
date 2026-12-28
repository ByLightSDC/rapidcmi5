import { useContext, useEffect, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import { CircleAlert } from 'lucide-react';
import { ButtonMinorUi } from '@rapid-cmi5/ui';
import { AuthContext } from '../contexts/AuthContext';
import { UserConfigContext } from '../contexts/UserConfigContext';
import { configureCertsModalId } from '../shared/modals/CertificateManagerModal';
import { configureGlobalGitConfigModalId } from '../shared/modals/GitGlobalConfigModal';
import { configureSSOPromptModalId } from '../shared/modals/SsoConfigModal';
import {
  clearStoragePromptModalId,
  configureCmi5CFGModalId,
} from './MoreSettingsDialogs';

export interface MoreSettingsPaneProps {
  /** Whether Settings is open. It is still drawn for a moment after it closed. */
  open: boolean;
  isDesktop: boolean;
  /** Closes Settings, which lies above the other dialogs, and opens one of them. */
  onOpenDialog: (type: string, playerConfig?: Record<string, unknown>) => void;
  onClose: () => void;
}

/** The settings that have no section of their own yet. */
export function MoreSettingsPane({
  open,
  isDesktop,
  onOpenDialog,
  onClose,
}: MoreSettingsPaneProps) {
  const { login, logout, token } = useContext(AuthContext);
  const { ssoConfig } = useContext(UserConfigContext);
  const [readFailed, setReadFailed] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const reading = useRef<symbol>();

  // The file is of no use to an author who closed Settings or left the section.
  useEffect(
    () => () => {
      reading.current = undefined;
    },
    [open],
  );

  const openPlayerConfig = async () => {
    if (reading.current) return;
    const request = Symbol();
    reading.current = request;
    setReadFailed(false);
    setIsReading(true);
    try {
      const config = await window.fsApi.readPlayerConfig();
      if (reading.current === request) {
        onOpenDialog(configureCmi5CFGModalId, config);
      }
    } catch {
      if (reading.current === request) setReadFailed(true);
    } finally {
      if (reading.current === request) {
        reading.current = undefined;
        setIsReading(false);
      }
    }
  };

  const signInOrOut = () => {
    if (token) logout();
    else login();
    onClose();
  };

  return (
    <Stack sx={{ gap: 'var(--rc-row)', alignItems: 'flex-start' }}>
      <ButtonMinorUi
        onClick={() => onOpenDialog(configureGlobalGitConfigModalId)}
      >
        Git Config
      </ButtonMinorUi>
      {isDesktop && (
        <>
          <ButtonMinorUi
            onClick={() => onOpenDialog(configureSSOPromptModalId)}
          >
            SSO Config
          </ButtonMinorUi>
          {/* A disabled button would lose the focus, and a second click does nothing. */}
          <ButtonMinorUi
            onClick={openPlayerConfig}
            aria-disabled={isReading}
            sxProps={isReading ? { color: 'text.disabled' } : {}}
          >
            {isReading ? 'Reading cfg.json…' : 'Edit cfg.json'}
          </ButtonMinorUi>
          {readFailed && (
            <Alert severity="error" icon={<CircleAlert size={20} />}>
              cfg.json could not be read, so it was not opened. Try again.
            </Alert>
          )}
          <ButtonMinorUi onClick={() => onOpenDialog(configureCertsModalId)}>
            TLS Certificates
          </ButtonMinorUi>
          {ssoConfig?.ssoEnabled && (
            <ButtonMinorUi onClick={signInOrOut}>
              {token ? 'Logout' : 'Login'}
            </ButtonMinorUi>
          )}
        </>
      )}
      <ButtonMinorUi onClick={() => onOpenDialog(clearStoragePromptModalId)}>
        Clear Data
      </ButtonMinorUi>
    </Stack>
  );
}
