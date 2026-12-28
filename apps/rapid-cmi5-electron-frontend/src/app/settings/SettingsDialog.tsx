import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import {
  Cable,
  CircleAlert,
  Ellipsis,
  Info,
  Laptop,
  Palette,
  Pencil,
  X,
} from 'lucide-react';
import type { EditorActions, SettingsSection } from '@rapid-cmi5/react-editor';
import { ModalDialog, SelectorMainUi } from '@rapid-cmi5/ui';
import { AboutPane } from './AboutPane';
import { AppearancePane } from './AppearancePane';
import {
  EditingSavingPane,
  type EditingSavingPaneProps,
} from './EditingSavingPane';
import { IntegrationsPane } from './IntegrationsPane';
import { MoreSettingsDialogs } from './MoreSettingsDialogs';
import {
  MoreSettingsPane,
  type MoreSettingsPaneProps,
} from './MoreSettingsPane';
import type { ChangedAddress } from './settingsChecks';
import { usePreferences, type ApplyOutcome } from './usePreferences';

interface Section {
  id: SettingsSection;
  title: string;
  description?: string;
  Icon: ComponentType<{ size?: number | string }>;
}

const appearanceSection: Section = {
  id: 'appearance',
  title: 'Appearance',
  description: 'Choose how RapidCMI5 looks on this device.',
  Icon: Palette,
};

interface SectionGroup {
  caption?: string;
  sections: Section[];
}

const groups: SectionGroup[] = [
  {
    caption: 'Personal',
    sections: [
      appearanceSection,
      {
        id: 'editing-saving',
        title: 'Editing & saving',
        description: 'See where your work goes.',
        Icon: Pencil,
      },
    ],
  },
  {
    caption: 'Workspace',
    sections: [
      {
        id: 'integrations',
        title: 'Integrations',
        description: 'Your Git accounts and your sign-in.',
        Icon: Cable,
      },
    ],
  },
  {
    sections: [
      { id: 'more', title: 'More settings', Icon: Ellipsis },
      { id: 'about', title: 'About', Icon: Info },
    ],
  },
];

/** Editing & saving is listed only when the host opened Settings there. */
const groupsFor = (initialSection: SettingsSection) =>
  groups.map((group) => ({
    ...group,
    sections: group.sections.filter(
      ({ id }) => id !== 'editing-saving' || id === initialSection,
    ),
  }));

export interface SettingsDialogProps extends EditingSavingPaneProps {
  open: boolean;
  /** The section that shows first each time the dialog opens. */
  initialSection: SettingsSection;
  onClose: () => void;
  isDesktop: boolean;
  /** Says whether the open project holds text that is not saved. */
  closeRisk?: EditorActions['closeRisk'];
}

interface OpenDialog {
  type: string;
  playerConfig: Record<string, unknown>;
  unsavedText: boolean;
}

const ignoreInput = (event: SyntheticEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

/**
 * Settings of this device. A choice shows at once and is saved by Apply, while
 * Cancel, Close and Escape put back what was there before.
 */
export function SettingsDialog({ closeRisk, ...props }: SettingsDialogProps) {
  const { open, onClose } = props;
  const [wasOpen, setWasOpen] = useState(open);
  const [opening, setOpening] = useState(0);
  const [dialog, setDialog] = useState<OpenDialog>();
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpening(opening + 1);
  }
  // Each opening is a new dialog, also while the last one is still fading out,
  // so the section, the focus and the choices always start anew.
  return (
    <>
      <SettingsWindow
        key={opening}
        {...props}
        onOpenDialog={(type, playerConfig = {}) => {
          onClose();
          setDialog({
            type,
            playerConfig,
            unsavedText: closeRisk ? !closeRisk().safe : false,
          });
        }}
      />
      {dialog && (
        <MoreSettingsDialogs
          modalObj={{ type: dialog.type, id: null, name: null }}
          playerConfig={dialog.playerConfig}
          unsavedText={dialog.unsavedText}
          onClose={() => setDialog(undefined)}
        />
      )}
    </>
  );
}

function SettingsWindow({
  open,
  initialSection,
  onClose,
  isDesktop,
  onOpenDialog,
  ...editingSaving
}: Omit<SettingsDialogProps, 'closeRisk'> &
  Pick<MoreSettingsPaneProps, 'onOpenDialog'>) {
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('sm'), { noSsr: true });
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)', {
    noSsr: true,
  });
  const preferences = usePreferences(open);
  const [section, setSection] = useState(initialSection);
  // The dialog that waits for the author to give up text that is not saved.
  const [waiting, setWaiting] =
    useState<Parameters<MoreSettingsPaneProps['onOpenDialog']>>();
  // Every field that Apply can refuse is in this section.
  const { fieldToFocus } = preferences;
  useEffect(() => {
    if (fieldToFocus) setSection('integrations');
  }, [fieldToFocus]);

  const closeWhenSaved = async (result: Promise<boolean>) => {
    if (await result) onClose();
  };
  const buttons = preferences.changed ? ['Cancel', 'Apply settings'] : ['Done'];

  return (
    <ModalDialog
      testId="settings-dialog"
      title="Settings"
      maxWidth="md"
      buttons={buttons}
      handleAction={(index) =>
        index === buttons.length - 1
          ? closeWhenSaved(preferences.apply())
          : onClose()
      }
      dialogProps={{
        open,
        fullWidth: true,
        // A press beside the dialog is too easily an accident to drop a choice.
        onClose: (_event, reason) => {
          if (reason === 'escapeKeyDown') onClose();
        },
        // The controls are still there while a choice is written and while the
        // dialog fades out. Input that reaches them then must change nothing and
        // must not take the focus.
        ...((!open || preferences.saving) && {
          onMouseDownCapture: ignoreInput,
          onClickCapture: ignoreInput,
          onKeyDownCapture: ignoreInput,
        }),
        ...(reducedMotion && { transitionDuration: 0 }),
        sx: {
          // The panel of AI Tools lies above the usual dialogs and would cover the buttons.
          zIndex: 'tooltip',
          // The theme sizes a dialog of this width by its content, so it would
          // change its width with the section.
          '& .MuiDialog-paper': {
            width: '100%',
            margin: narrow ? 'var(--rc-gap)' : 'var(--rc-page-pad)',
            maxHeight: `calc(100% - 2 * ${narrow ? 'var(--rc-gap)' : 'var(--rc-page-pad)'})`,
          },
          // A window this low, such as a zoomed one, has no room for a part that
          // scrolls between the title and the buttons, so the whole dialog scrolls.
          '@media (max-height: 25rem)': {
            '& .MuiDialog-paper': { overflowY: 'auto' },
            '& .contentBox, & .MuiDialogContent-root': {
              flex: 'none',
              height: 'auto',
              overflow: 'visible',
            },
          },
        },
      }}
      sxProps={{
        flexDirection: narrow ? 'column' : 'row',
        height: '28rem',
        overflowY: 'hidden',
      }}
    >
      <>
        <IconButton
          aria-label="Close settings"
          onClick={onClose}
          sx={{
            position: 'absolute',
            insetBlockStart: 'var(--rc-row)',
            insetInlineEnd: 'var(--rc-row)',
            color: 'text.primary',
          }}
        >
          <X size={20} />
        </IconButton>
        <Sections
          groups={groupsFor(initialSection)}
          section={section}
          onSelect={setSection}
          narrow={narrow}
          outcome={preferences.outcome}
          panes={{
            appearance: (
              <AppearancePane
                preference={preferences.appearance}
                shown={!preferences.themeFailed}
                onPreview={preferences.previewAppearance}
              />
            ),
            'editing-saving': <EditingSavingPane {...editingSaving} />,
            integrations: (
              <IntegrationsPane
                isDesktop={isDesktop}
                author={preferences.author}
                onAuthorChange={preferences.changeAuthor}
                signIn={preferences.signIn}
                onSignInChange={preferences.changeSignIn}
                problems={preferences.problems}
                fieldToFocus={fieldToFocus}
                onFieldFocused={preferences.onFieldFocused}
              />
            ),
            more: (
              <MoreSettingsPane
                open={open}
                isDesktop={isDesktop}
                onOpenDialog={(...request) =>
                  preferences.textChanged
                    ? setWaiting(request)
                    : onOpenDialog(...request)
                }
              />
            ),
            about: <AboutPane isDesktop={isDesktop} />,
          }}
        />
        {preferences.review && (
          <AddressReview
            addresses={preferences.review}
            onCancel={preferences.endReview}
            onConfirm={() => closeWhenSaved(preferences.confirmReview())}
          />
        )}
        {waiting && (
          <DropQuestion
            onCancel={() => setWaiting(undefined)}
            onConfirm={() => {
              setWaiting(undefined);
              onOpenDialog(...waiting);
            }}
          />
        )}
      </>
    </ModalDialog>
  );
}

/** Asks before Settings closes for another dialog and drops what was entered. */
function DropQuestion({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  return (
    <ModalDialog
      testId="settings-drop-question"
      title={<span id={titleId}>Drop your changes?</span>}
      message="Settings closes to open this. What you changed in Integrations is not saved yet."
      buttons={['Keep editing', 'Drop changes']}
      handleAction={(index) => (index === 1 ? onConfirm() : onCancel())}
      dialogProps={{
        open: true,
        'aria-labelledby': titleId,
        sx: { zIndex: 'tooltip' },
        onClose: (_event, reason) => {
          if (reason === 'escapeKeyDown') onCancel();
        },
      }}
    />
  );
}

/** Shows which addresses change, because the app sends the next sign-in there. */
function AddressReview({
  addresses,
  onCancel,
  onConfirm,
}: {
  addresses: ChangedAddress[];
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  return (
    <ModalDialog
      testId="settings-address-review"
      title={<span id={titleId}>Use these addresses?</span>}
      buttons={['Cancel', 'Use addresses']}
      handleAction={(index) => (index === 1 ? onConfirm() : onCancel())}
      dialogProps={{
        open: true,
        fullWidth: true,
        'aria-labelledby': titleId,
        sx: { zIndex: 'tooltip' },
        onClose: (_event, reason) => {
          if (reason === 'escapeKeyDown') onCancel();
        },
      }}
    >
      <Box
        sx={{
          display: 'grid',
          gap: 'var(--rc-row)',
          padding: 'var(--rc-row) var(--rc-panel-pad)',
          overflowWrap: 'anywhere',
        }}
      >
        <Typography variant="body2">
          Your sign-in and the services you use go to these addresses. You sign
          in again after this change.
        </Typography>
        <Box component="dl" sx={{ margin: 0 }}>
          {addresses.map(({ label, from, to }) => (
            <Box key={label} sx={{ marginBlockEnd: 'var(--rc-row)' }}>
              <Typography component="dt" variant="body2" fontWeight="bold">
                {label}
              </Typography>
              <Typography component="dd" variant="body2" sx={{ margin: 0 }}>
                New: {to || 'none'}
              </Typography>
              <Typography
                component="dd"
                variant="body2"
                sx={{ margin: 0, color: 'text.secondary' }}
              >
                Before: {from || 'none'}
              </Typography>
            </Box>
          ))}
        </Box>
      </Box>
    </ModalDialog>
  );
}

/** The list of sections beside the current one, or a select above it in a narrow window. */
function Sections({
  groups,
  section,
  onSelect,
  narrow,
  outcome,
  panes,
}: {
  groups: SectionGroup[];
  section: SettingsSection;
  onSelect: (section: SettingsSection) => void;
  narrow: boolean;
  outcome: ApplyOutcome | undefined;
  panes: Partial<Record<SettingsSection, ReactNode>>;
}) {
  const sections = groups.flatMap((group) => group.sections);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // The host can ask for a section that this version does not have.
  const current =
    sections.find(({ id }) => id === section) ?? appearanceSection;

  return (
    <>
      {narrow ? (
        <Box sx={{ flex: 'none', padding: 'var(--rc-gap) var(--rc-row)' }}>
          <SelectorMainUi
            id="settings-section"
            label="Settings section"
            defaultValue={current.title}
            options={sections.map(({ title }) => title)}
            // The menu has to open above the raised dialog.
            SelectProps={{ MenuProps: { sx: { zIndex: 'tooltip' } } }}
            onSelect={(title) => {
              const chosen = sections.find((entry) => entry.title === title);
              if (chosen) onSelect(chosen.id);
            }}
          />
        </Box>
      ) : (
        <SectionList
          groups={groups}
          current={current.id}
          onSelect={(next) => {
            onSelect(next);
            titleRef.current?.focus();
          }}
        />
      )}
      <SectionBody section={current} titleRef={titleRef} outcome={outcome}>
        {panes[current.id]}
      </SectionBody>
    </>
  );
}

function SectionList({
  groups,
  current,
  onSelect,
}: {
  groups: SectionGroup[];
  current: SettingsSection;
  onSelect: (section: SettingsSection) => void;
}) {
  return (
    <Box
      component="nav"
      aria-label="Settings sections"
      sx={{
        flex: 'none',
        width: '14rem',
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--rc-row)',
        padding: 'var(--rc-row)',
        borderInlineEnd: '1px solid var(--rc-seam)',
      }}
    >
      {groups.map(({ caption, sections: listed }) => (
        <Box key={caption ?? 'end'}>
          {caption && (
            <Typography
              variant="caption"
              component="p"
              sx={{ color: 'text.secondary', paddingInline: 'var(--rc-gap)' }}
            >
              {caption}
            </Typography>
          )}
          {listed.map(({ id, title, Icon }) => (
            <Button
              key={id}
              fullWidth
              disableRipple
              aria-current={id === current ? 'page' : undefined}
              onClick={() => onSelect(id)}
              sx={{
                justifyContent: 'flex-start',
                gap: 'var(--rc-gap)',
                textAlign: 'start',
                paddingInline: 'var(--rc-gap)',
                color: 'text.primary',
                '&:hover': { backgroundColor: 'action.hover' },
                '&[aria-current]': {
                  color: 'primary.main',
                  backgroundColor: 'action.selected',
                },
              }}
            >
              <Icon size={20} />
              {title}
            </Button>
          ))}
        </Box>
      ))}
    </Box>
  );
}

/** One section under its title. Focus starts on the title, so it is read first. */
function SectionBody({
  section: { title, description },
  titleRef,
  outcome,
  children,
}: {
  section: Section;
  titleRef: RefObject<HTMLHeadingElement>;
  outcome: ApplyOutcome | undefined;
  children: ReactNode;
}) {
  const titleId = useId();
  useEffect(() => titleRef.current?.focus(), [titleRef]);

  return (
    <Box
      component="section"
      aria-labelledby={titleId}
      sx={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          padding: 'var(--rc-row) var(--rc-panel-pad)',
        }}
      >
        <Typography
          id={titleId}
          ref={titleRef}
          tabIndex={-1}
          component="h3"
          variant="h5"
          sx={{
            width: 'fit-content',
            marginBlockEnd: 'var(--rc-gap)',
            outlineOffset: 'var(--rc-focus-width)',
            '&:focus-visible': {
              outline: 'var(--rc-focus-width) solid var(--rc-focus)',
            },
          }}
        >
          {title}
        </Typography>
        {description && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {description}
          </Typography>
        )}
        <Box sx={{ marginBlockStart: 'var(--rc-panel-pad)' }}>{children}</Box>
      </Box>
      {/* It stands in every section, next to the button that was pressed. */}
      {outcome && (
        <Alert
          severity="error"
          icon={<CircleAlert size={20} />}
          sx={{
            flex: 'none',
            maxHeight: '40%',
            overflowY: 'auto',
            marginInline: 'var(--rc-panel-pad)',
            overflowWrap: 'anywhere',
          }}
        >
          {outcome.saved.length > 0 && (
            <div>Saved: {outcome.saved.join(', ')}.</div>
          )}
          {outcome.failed.map(({ item, reason }) => (
            <div key={item}>
              Not saved: {item}. {reason}
            </div>
          ))}
        </Alert>
      )}
      <Typography
        variant="body2"
        sx={{
          flex: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--rc-gap)',
          padding: 'var(--rc-gap) var(--rc-panel-pad)',
          color: 'text.secondary',
        }}
      >
        <Laptop size={16} aria-hidden="true" />
        This device
      </Typography>
    </Box>
  );
}
