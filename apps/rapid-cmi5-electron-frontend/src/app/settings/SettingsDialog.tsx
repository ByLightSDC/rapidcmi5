import {
  useEffect,
  useLayoutEffect,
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
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import {
  BookOpen,
  FlaskConical,
  Link2,
  CircleAlert,
  ChevronRight,
  Play,
  Ellipsis,
  Info,
  Laptop,
  Palette,
  Pencil,
  Settings,
  SquareTerminal,
  X,
} from 'lucide-react';
import type {
  CourseSection,
  OpenExportForm,
  ShowCoursePanel,
  EditorActions,
  SettingsSection,
} from '@rapid-cmi5/react-editor';
import {
  ModalDialog,
  SelectorMainUi,
  ToolButton,
  settingsLayout as layout,
  productTokens,
  controlSizes,
} from '@rapid-cmi5/ui';
import { AboutPane } from './AboutPane';
import { AddressReview } from './AddressReview';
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
        Icon: Link2,
      },
      {
        id: 'developer-tools',
        title: 'Developer tools',
        description:
          'Choose which tools appear in this workspace on this device.',
        Icon: SquareTerminal,
      },
      { id: 'more', title: 'More settings', Icon: Ellipsis },
      { id: 'about', title: 'About', Icon: Info },
    ],
  },
  {
    caption: 'Current course',
    sections: [
      {
        id: 'course-details',
        title: 'Course details',
        Icon: BookOpen,
        description: 'View the course ID and change its name.',
      },
      {
        id: 'player-appearance',
        title: 'Player appearance',
        Icon: Play,
        description:
          'Set the reading width, spacing and alignment for learners.',
      },
      {
        id: 'lab-connections',
        title: 'Lab connections',
        Icon: FlaskConical,
        description: 'Edit each lab on the slide that contains it.',
      },
    ],
  },
];

export interface SettingsDialogProps extends EditingSavingPaneProps {
  open: boolean;
  showCoursePanel?: ShowCoursePanel;
  fromExport?: OpenExportForm;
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
  showCoursePanel,
  fromExport,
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
  const [pendingEdit, setPendingEdit] = useState<() => void>();
  const enterEditor = (action: () => void) => {
    onClose();
    fromExport?.close();
    action();
  };
  const coursePage = (page: CourseSection) => (
    <CoursePage
      section={page}
      close={onClose}
      edit={(action) => {
        if (fromExport?.changed) setPendingEdit(() => action);
        else enterEditor(action);
      }}
      pending={preferences.changed}
      show={open ? showCoursePanel : undefined}
    />
  );
  const inCourse =
    section === 'course-details' ||
    section === 'lab-connections' ||
    section === 'player-appearance';
  const buttons = preferences.changed ? ['Cancel', 'Apply settings'] : ['Done'];

  return (
    <ModalDialog
      testId="settings-dialog"
      title={narrow ? 'Settings' : undefined}
      maxWidth="md"
      buttons={buttons}
      actionStart={
        <Typography
          variant="body2"
          sx={{
            ...layout.themeLabel,
            flex: '1 1 auto',
            flexWrap: 'wrap',
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--rc-gap)',
            color: 'text.secondary',
          }}
        >
          {inCourse ? (
            <BookOpen size={controlSizes.smallIcon} aria-hidden="true" />
          ) : (
            <Laptop size={controlSizes.smallIcon} aria-hidden="true" />
          )}
          <span>{inCourse ? 'This course' : 'This device'}</span>
          {section === 'appearance' && (
            <span role="status">
              {preferences.appearance === 'system' &&
                !preferences.themeFailed &&
                `Your device is in ${theme.palette.mode} mode.`}
            </span>
          )}
        </Typography>
      }
      handleAction={(index) =>
        index === buttons.length - 1
          ? closeWhenSaved(preferences.apply())
          : onClose()
      }
      dialogProps={{
        open,
        fullWidth: true,
        slotProps: { paper: { 'aria-label': 'Settings' } },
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
          // The theme sizes a dialog of this width by its content, so it would
          // change its width with the section.
          '& .MuiDialog-paper': {
            width: '100%',
            maxWidth: layout.width,
            height: layout.height,
            margin: narrow ? 'var(--rc-gap)' : 'var(--rc-page-pad)',
            maxHeight: `calc(100% - 2 * ${narrow ? 'var(--rc-gap)' : 'var(--rc-page-pad)'})`,
          },
          '& .MuiDialogActions-root': {
            borderBlockStart: layout.seam,
            px: narrow ? 2 : 3,
            py: 2,
            ...(narrow ? {} : { ml: layout.navigation }),
          },
          '& .MuiDialogActions-root button': {
            minWidth: layout.actionWidth,
            minHeight: controlSizes.target,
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
        ml: narrow ? 0 : layout.navigation,
        flex: 1,
        minHeight: 0,
        overflowY: 'hidden',
      }}
    >
      <>
        <Box
          sx={{
            position: 'absolute',
            top: layout.closeInset,
            right: layout.closeInset,
            zIndex: 1,
          }}
        >
          <ToolButton label="Close settings" Icon={X} onClick={onClose} />
        </Box>
        <Sections
          groups={groups}
          section={section}
          onSelect={setSection}
          narrow={narrow}
          outcome={preferences.outcome}
          panes={{
            'course-details': coursePage('course-details'),
            'player-appearance': coursePage('player-appearance'),
            'lab-connections': coursePage('lab-connections'),
            appearance: (
              <>
                <AppearancePane
                  preference={preferences.appearance}
                  onPreview={preferences.previewAppearance}
                />
                {showCoursePanel && (
                  <Button
                    onClick={() => setSection('player-appearance')}
                    fullWidth
                    aria-label="Change player appearance"
                    color="inherit"
                    sx={{
                      textAlign: 'start',
                      mt: 'var(--rc-panel-pad)',
                      pt: 'var(--rc-row)',
                      borderBlockStart: layout.seam,
                      borderRadius: 0,
                    }}
                    startIcon={
                      <Play
                        size={controlSizes.smallIcon}
                        color="var(--rc-link)"
                      />
                    }
                    endIcon={<ChevronRight size={controlSizes.smallIcon} />}
                  >
                    <Box component="span" sx={{ flex: 1 }}>
                      Player appearance
                      <Typography
                        component="span"
                        display="block"
                        variant="body2"
                        color="text.secondary"
                      >
                        Change what learners see in this course.
                      </Typography>
                    </Box>
                  </Button>
                )}
              </>
            ),
            'editing-saving': (
              <>
                <FormControlLabel
                  label="Show formatting on selection"
                  control={
                    <Switch
                      slotProps={{ input: { role: 'switch' } }}
                      checked={preferences.editor.formattingOnSelection}
                      disabled={preferences.saving}
                      onChange={(_, checked) =>
                        preferences.changeEditor({
                          formattingOnSelection: checked,
                        })
                      }
                    />
                  }
                />
                <EditingSavingPane {...editingSaving} />
              </>
            ),
            'developer-tools': (
              <>
                <FormControlLabel
                  label="Developer tools"
                  control={
                    <Switch
                      slotProps={{ input: { role: 'switch' } }}
                      checked={preferences.editor.developerTools}
                      disabled={preferences.saving}
                      onChange={(_, checked) =>
                        preferences.changeEditor({ developerTools: checked })
                      }
                    />
                  }
                />
                <Typography component="h3" variant="h6" sx={{ mt: 2 }}>
                  In the editor
                </Typography>
                <Typography variant="body2">
                  Source Control lets you stage files, review commit history,
                  discard changes to one file, go back to an earlier commit,
                  restore a stash and finish a merge with Merge Changes. Changes
                  is always available for committing, pulling and pushing.
                </Typography>
                <Typography variant="body2" sx={{ mt: 1 }}>
                  {isDesktop
                    ? 'Turn on Developer tools to show Terminal at the top of Recent projects and in the project menu. Terminal opens a shell on your computer. Turning Developer tools off hides Terminal and keeps its session running.'
                    : 'Terminal requires the desktop app because a browser cannot open a shell on your computer.'}
                </Typography>
              </>
            ),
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
            message="Your sign-in and the services you use go to these addresses. You sign in again after this change."
            addresses={preferences.review}
            onCancel={preferences.endReview}
            onConfirm={() => closeWhenSaved(preferences.confirmReview())}
          />
        )}
        {pendingEdit && (
          <DropQuestion
            message="Opening the editor closes Export. Your new file name will be lost."
            onCancel={() => {
              setPendingEdit(undefined);
              onClose();
            }}
            onConfirm={() => {
              setPendingEdit(undefined);
              enterEditor(pendingEdit);
            }}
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
  message = 'Settings closes to open this. What you changed in Integrations is not saved yet.',
  onCancel,
  onConfirm,
}: {
  message?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  return (
    <ModalDialog
      testId="settings-drop-question"
      title={<span id={titleId}>Drop your changes?</span>}
      message={message}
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
        position: 'absolute',
        insetBlock: 0,
        left: 0,
        width: layout.navigation,
        ...layout.navigationStyle,
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: layout.sectionGap,
        padding: layout.navInset,
      }}
    >
      <Typography
        component="h2"
        variant="h6"
        sx={{ ...layout.heading, ...layout.navigationTitle }}
      >
        <Settings size={controlSizes.icon} color="var(--rc-link)" />
        Settings
      </Typography>
      {groups.map(({ caption, sections: listed }) => (
        <Box
          key={caption ?? 'end'}
          sx={{ display: 'grid', gap: layout.navGap }}
        >
          {caption && (
            <Typography variant="caption" component="p" sx={layout.groupLabel}>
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
                ...layout.item,
                minHeight: layout.row,
                fontSize: controlSizes.actionText,
              }}
            >
              <Icon size={layout.icon} />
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
          px: { xs: 1.5, sm: layout.inset },
          pt: { xs: 1, sm: layout.top },
          pb: 2,
        }}
      >
        <Typography
          id={titleId}
          ref={titleRef}
          tabIndex={-1}
          component="h2"
          variant="h5"
          sx={{
            ...layout.heading,
            fontSize: productTokens.font.size.l,
            lineHeight: 1.4,
            fontWeight: 620,
            maxWidth: 'calc(100% - var(--rc-control-height))',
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
          icon={<CircleAlert size={controlSizes.icon} />}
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
    </Box>
  );
}

function CoursePage({
  section,
  close,
  edit,
  pending,
  show,
}: {
  section: CourseSection;
  close: () => void;
  edit: (action: () => void) => void;
  pending: boolean;
  show?: ShowCoursePanel;
}) {
  const target = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!target.current || !show) return;
    show({ section, target: target.current, close, edit, pending });
    return () => show(null);
  }, [section, show, close, edit, pending]);
  return show ? (
    <div ref={target} />
  ) : (
    <Typography variant="body2">
      Open a slide in the visual editor to change course settings.
    </Typography>
  );
}
