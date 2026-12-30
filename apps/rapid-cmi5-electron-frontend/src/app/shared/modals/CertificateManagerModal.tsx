import { ShieldCheck, Trash2, Upload } from 'lucide-react';
import {
  Fragment,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {
  ButtonMinorUi,
  controlSizes,
  productTokens,
  CommonAppModalState,
  ModalDialog,
} from '@rapid-cmi5/ui';
import {
  Box,
  Button,
  IconButton,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Typography,
  Alert,
} from '@mui/material';
import type { CertIdentity } from '@rapid-cmi5/cmi5-build-common';
import { UserConfigContext } from '../../contexts/UserConfigContext';
import { ReadState } from '../../settings/ReadState';
import { reasonOf } from '../../settings/settingsChecks';

const iconInset = {
  padding: (controlSizes.icon - controlSizes.smallIcon) / 2,
  boxSizing: 'border-box',
} as const;

export const configureCertsModalId = 'configureCertsModalId';

/** A file that is not added yet, with what its certificates say. */
interface ChosenFile {
  filename: string;
  contents: string;
  identities: CertIdentity[];
}

const nameOf = (name: string) => name || 'No name';

function validity({ validTo }: CertIdentity): string {
  const date = new Date(validTo);
  const day = date.toLocaleDateString();
  return date < new Date() ? `Expired on ${day}` : `Valid until ${day}`;
}

export default function CertificateManagerModal({
  modalObj,
  handleCloseModal,
}: {
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
}) {
  const { certs, reads, addCert, removeCert } = useContext(UserConfigContext);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [chosen, setChosen] = useState<ChosenFile>();
  const returnsFocus = useRef(false);

  // The button takes the focus only after it is enabled again.
  useEffect(() => {
    if (loading || !returnsFocus.current) return;
    returnsFocus.current = false;
    uploadRef.current?.focus();
  }, [loading, chosen]);

  const run = async (action: () => Promise<void>) => {
    setError(undefined);
    setLoading(true);
    try {
      await action();
    } catch (err) {
      setError(reasonOf(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setChosen(undefined);
    run(async () => {
      try {
        const contents = await file.text();
        const identities = await window.userSettingsApi.readCert(
          file.name,
          contents,
        );
        setChosen({ filename: file.name, contents, identities });
      } finally {
        // Reset the input so the same file can be re-selected
        input.value = '';
      }
    });
  };

  const closeChosen = () => {
    setChosen(undefined);
    returnsFocus.current = true;
  };

  const handleAdd = ({ filename, contents }: ChosenFile) =>
    run(async () => {
      await addCert(filename, contents);
      closeChosen();
    });

  return (
    <ModalDialog
      inset
      testId={configureCertsModalId}
      buttons={['Close']}
      onEscape={handleCloseModal}
      dialogProps={{ open: modalObj.type === configureCertsModalId }}
      handleAction={handleCloseModal}
      title="TLS Certificates"
      maxWidth="sm"
    >
      <Box sx={{ py: 1 }}>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Add custom CA certificates for connecting to servers with self-signed
          or internal certificates. Certificates must be in PEM format (.pem,
          .crt, .cer).
        </Typography>

        {error && (
          <Alert
            severity="error"
            sx={{ mb: 2 }}
            onClose={() => setError(undefined)}
          >
            {error}
          </Alert>
        )}

        <ReadState setting="certs" title="certificates" />
        {reads.certs.state !== 'loaded' ? null : certs.length > 0 ? (
          <List dense>
            {certs.map((cert) => (
              <ListItem
                key={cert.id}
                secondaryAction={
                  <IconButton
                    edge="end"
                    aria-label={`Delete ${cert.filename}`}
                    disabled={loading}
                    onClick={() => run(() => removeCert(cert.id))}
                  >
                    <Trash2
                      size={productTokens.font.size.l}
                      style={iconInset}
                    />
                  </IconButton>
                }
              >
                <ListItemIcon>
                  <ShieldCheck
                    size={productTokens.font.size.l}
                    style={iconInset}
                    color="var(--rc-link)"
                  />
                </ListItemIcon>
                <ListItemText
                  primary={
                    cert.identities
                      ?.map(({ subject }) => nameOf(subject))
                      .join('; ') ?? 'This certificate cannot be read'
                  }
                  secondary={[
                    ...(cert.identities?.map(validity) ?? []),
                    cert.filename,
                  ].join(' · ')}
                  sx={{ overflowWrap: 'anywhere' }}
                />
              </ListItem>
            ))}
          </List>
        ) : (
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ textAlign: 'center', py: 3 }}
          >
            No custom certificates installed.
          </Typography>
        )}

        {chosen && (
          <ChosenCertificates
            identities={chosen.identities}
            disabled={loading}
            onAdd={() => handleAdd(chosen)}
            onCancel={closeChosen}
          />
        )}

        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pem,.crt,.cer"
            hidden
            onChange={handleFileSelect}
          />
          <Button
            ref={uploadRef}
            variant="outlined"
            startIcon={<Upload size={controlSizes.icon} style={iconInset} />}
            onClick={() => fileInputRef.current?.click()}
            disabled={loading}
          >
            Upload Certificate
          </Button>
        </Box>

        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ mt: 2, display: 'block' }}
        >
          Adding or removing a certificate counts at once for new connections.
          Close does not undo it.
        </Typography>
      </Box>
    </ModalDialog>
  );
}

/** Shows whom a chosen file belongs to, before its certificates are trusted. */
function ChosenCertificates({
  identities,
  disabled,
  onAdd,
  onCancel,
}: {
  identities: CertIdentity[];
  disabled: boolean;
  onAdd: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  return (
    <Box
      component="section"
      aria-labelledby={titleId}
      sx={{ overflowWrap: 'anywhere' }}
    >
      <Typography id={titleId} ref={titleRef} tabIndex={-1} variant="h6">
        Trust this certificate?
      </Typography>
      {identities.map((identity) => (
        <Box component="dl" key={identity.fingerprint} sx={{ marginBlock: 1 }}>
          {[
            ['Belongs to', nameOf(identity.subject)],
            ['Issued by', nameOf(identity.issuer)],
            ['Validity', validity(identity)],
            ['SHA-256 fingerprint', identity.fingerprint],
          ].map(([label, value]) => (
            <Fragment key={label}>
              <Typography component="dt" variant="body2" fontWeight="bold">
                {label}
              </Typography>
              <Typography component="dd" variant="body2" sx={{ margin: 0 }}>
                {value}
              </Typography>
            </Fragment>
          ))}
        </Box>
      ))}
      <ButtonMinorUi disabled={disabled} onClick={onCancel}>
        Cancel
      </ButtonMinorUi>
      <ButtonMinorUi disabled={disabled} onClick={onAdd}>
        Add certificate
      </ButtonMinorUi>
    </Box>
  );
}
