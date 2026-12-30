import {
  controlSizes,
  dialogLayout,
  FormControlUIProvider,
  FormStateType,
  MiniForm,
  ModalDialog,
  CommonAppModalState,
  useToaster,
} from '@rapid-cmi5/ui';
import { ChevronRight, Package, Palette, Server } from 'lucide-react';
import * as yup from 'yup';

import Grid from '@mui/material/Grid2';

import { Controller, type UseFormReturn } from 'react-hook-form';
import {
  Box,
  Button,
  InputAdornment,
  LinearProgress,
  List,
  ListItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useHostOptions } from '../../../../app/HostOptionsContext';
import { useRapidCmi5Opts } from '../../../../state/session/RapidCmi5OptsContext';
import type {
  ConfirmLabLinks,
  DownloadCmi5Type,
  SavedExport,
} from '../../../../state/dialogs/CourseBuilderApiTypes';
import {
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { GitContext } from '../../../../state/session/GitContext';
import { CourseProblems, useCourseChecks } from './CourseProblems';
import { downloadCmi5ZipModalId } from '../../../../state/dialogs/constants';

/** A longer list would not fit in the notification. */
const MAX_LISTED_SLIDES = 5;

const baseName = (value: string) => value.trim().replace(/(?:\.zip)+$/i, '');
const validationSchema = yup.object({
  zipName: yup
    .string()
    .required('Enter a file name.')
    .test(
      'name',
      'Enter a file name without a folder path.',
      (value) =>
        typeof value === 'string' &&
        Boolean(baseName(value)) &&
        !/[\\/]/.test(value),
    ),
});

function destinationOf(address?: string): string | undefined {
  if (!address) return;
  try {
    const url = new URL(
      address,
      address.startsWith('/') ? window.location.href : undefined,
    );
    if (url.username || url.password) return;
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.origin
      : undefined;
  } catch {
    return;
  }
}

type Stage =
  | 'ready'
  | 'building'
  | 'linking'
  | { lessons: string[]; saved: SavedExport | 'previous' };

function count(total: number, noun: string) {
  return `${total} ${noun}${total === 1 ? '' : 's'}`;
}

function PlayerPicture({ title, slide }: { title?: string; slide?: string }) {
  return (
    <Box aria-hidden="true" sx={dialogLayout.preview}>
      <Box sx={dialogLayout.player}>
        <Box
          sx={{
            px: 1.5,
            py: 1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {title}
        </Box>
        <Stack direction="row" sx={{ height: '100%' }}>
          <Stack
            spacing={1}
            sx={{ width: '26%', backgroundColor: 'var(--rc-outline)', p: 1 }}
          >
            <Box
              sx={{ ...dialogLayout.previewLine, bgcolor: 'var(--rc-action)' }}
            />
            <Box sx={dialogLayout.previewLine} />
            <Box sx={dialogLayout.previewLine} />
          </Stack>
          <Stack spacing={1} sx={{ flex: 1, minWidth: 0, p: 1.5 }}>
            <Box
              sx={{
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                ...dialogLayout.playerSlide,
              }}
            >
              {slide}
            </Box>
            <Box sx={dialogLayout.previewLine} />
            <Box sx={{ ...dialogLayout.previewLine, width: '82%' }} />
            <Box
              sx={{
                ...dialogLayout.previewLine,
                width: '22%',
                height: 'var(--rc-row)',
                alignSelf: 'flex-end',
                bgcolor: 'var(--rc-action)',
              }}
            />
          </Stack>
        </Stack>
      </Box>
    </Box>
  );
}

export function DownloadCmi5ZipForm({
  courseTitle,
  defaultData,
  modalObj,
  handleCloseModal,
  handleModalAction,
}: {
  courseTitle?: string;
  defaultData: DownloadCmi5Type;
  modalObj: CommonAppModalState;
  handleCloseModal: () => void;
  handleModalAction: (
    modalId: string,
    buttonAction: number,
    data?: DownloadCmi5Type,
  ) => void;
}) {
  const { handleDownloadCmi5Zip, clearExport } = useContext(GitContext);
  const labAddress = useRapidCmi5Opts().apiUrls?.rangeUrl;
  const destination = destinationOf(labAddress);
  const { course, checks, failed } = useCourseChecks();
  const title = courseTitle ?? course?.courseTitle;
  const { settings } = useHostOptions();
  const fileId = useId();
  const lessons = course?.blocks?.flatMap((block) => block.aus) ?? [];
  const slides = lessons.reduce(
    (total, lesson) => total + (lesson.slides?.length ?? 0),
    0,
  );
  const [stage, setStage] = useState<Stage>('ready');
  const decide = useRef<(approved: boolean) => void>();
  const active = useRef(false);
  const initial = useMemo(
    () => ({ zipName: baseName(defaultData.zipName) }),
    [defaultData.zipName],
  );
  const displayToaster = useToaster();
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      decide.current?.(false);
      decide.current = undefined;
      clearExport();
    };
  }, [clearExport]);

  const confirmLinks: ConfirmLabLinks = (names, saved) => {
    if (!active.current || !labAddress) return Promise.resolve(false);
    if (!destination) {
      return Promise.reject(
        new Error(
          'The course was exported, but the lessons could not be linked. Set the lab address to an HTTP or HTTPS URL in Settings.',
        ),
      );
    }
    return new Promise((resolve) => {
      decide.current = resolve;
      setStage({ lessons: names, saved });
    });
  };
  const answer = (approved: boolean) => {
    decide.current?.(approved);
    decide.current = undefined;
    if (approved) setStage('linking');
  };

  const exportCourse = async (fields: DownloadCmi5Type) => {
    const data = { zipName: baseName(fields.zipName) + '.zip' };
    const missingSlides: string[] = [];
    setStage('building');
    try {
      const outcome = await handleDownloadCmi5Zip(
        data,
        (message) => missingSlides.push(message),
        confirmLinks,
      );
      if (!active.current || outcome === 'canceled') return;
      const message =
        outcome === 'linked'
          ? 'Lab links finished'
          : outcome === 'skipped'
            ? 'Remaining lab links skipped'
            : outcome === 'started'
              ? 'Download started'
              : `Course saved to ${outcome.filePath}`;
      if (missingSlides.length === 0) {
        displayToaster({ message, severity: 'success' });
      } else {
        const listed = missingSlides.slice(0, MAX_LISTED_SLIDES);
        const others = missingSlides.length - listed.length;
        displayToaster({
          message: [
            `${message}. Some slides are missing.`,
            ...listed,
            ...(others > 0
              ? [`Slides with the same problem: ${others} more.`]
              : []),
          ].join('\n'),
          severity: 'warning',
          // The author needs time to note the files, and can close the message.
          autoHideDuration: 60_000,
        });
      }
      handleModalAction(modalObj.type, 1, data);
    } finally {
      if (active.current) setStage('ready');
    }
  };

  const pullFormFields = (
    { control, formState: { isDirty } }: UseFormReturn,
    { errors }: FormStateType,
  ) => (
    <>
      <Grid size={12} sx={{ display: stage === 'ready' ? 'block' : 'none' }}>
        <Stack spacing={2}>
          <Box sx={settings ? dialogLayout.exportColumns : undefined}>
            <Stack gap={2} sx={{ height: '100%' }}>
              <Box>
                <Typography sx={dialogLayout.exportSection}>
                  Student cmi5 package
                </Typography>
                {course && (
                  <Typography sx={dialogLayout.exportDetail}>
                    {[
                      count(lessons.length, 'lesson'),
                      count(slides, 'slide'),
                      ...(checks ? [count(checks.questions, 'question')] : []),
                    ].join(' · ')}
                  </Typography>
                )}
              </Box>
              <Stack spacing={0.5}>
                <Typography
                  component="label"
                  htmlFor={fileId}
                  sx={dialogLayout.exportLabel}
                >
                  File name
                </Typography>
                <Controller
                  name="zipName"
                  control={control}
                  render={({ field: { ref, ...field } }) => (
                    <TextField
                      {...field}
                      inputRef={ref}
                      size="small"
                      fullWidth
                      id={fileId}
                      sx={dialogLayout.fileName}
                      required
                      onChange={(event) =>
                        field.onChange(
                          event.target.value.replace(/(?:\.zip)+$/i, ''),
                        )
                      }
                      error={Boolean(errors?.zipName)}
                      helperText={errors?.zipName?.message}
                      slotProps={{
                        input: {
                          endAdornment: (
                            <InputAdornment position="end">.zip</InputAdornment>
                          ),
                        },
                      }}
                    />
                  )}
                />
              </Stack>
              <Stack spacing={1} sx={{ mt: 'auto' }}>
                <CourseProblems checks={checks} failed={failed} />
                {settings && (
                  <Button
                    type="button"
                    sx={{
                      ...dialogLayout.exportRow,
                      ...dialogLayout.exportLab,
                    }}
                    onClick={() =>
                      settings.open('lab-connections', {
                        changed: isDirty,
                        close: handleCloseModal,
                      })
                    }
                    startIcon={<Server size={controlSizes.smallIcon} />}
                    endIcon={<ChevronRight size={controlSizes.smallIcon} />}
                  >
                    Lab connections
                    <Typography
                      component="span"
                      variant="body2"
                      sx={dialogLayout.exportCount}
                    >
                      {checks && count(checks.labLessons, 'lesson')}
                    </Typography>
                  </Button>
                )}
              </Stack>
            </Stack>
            {settings && (
              <Box
                sx={{
                  ...dialogLayout.exportCard,
                  display: 'flex',
                  flexDirection: { xs: 'row', sm: 'column' },
                }}
              >
                <PlayerPicture
                  title={title}
                  slide={lessons[0]?.slides?.[0]?.slideTitle}
                />
                <Button
                  type="button"
                  fullWidth
                  sx={{
                    ...dialogLayout.exportRow,
                    ...dialogLayout.playerAction,
                  }}
                  onClick={() =>
                    settings.open('player-appearance', {
                      changed: isDirty,
                      close: handleCloseModal,
                    })
                  }
                  endIcon={<ChevronRight size={controlSizes.smallIcon} />}
                >
                  <Stack component="span" sx={{ flex: 1 }}>
                    <Stack
                      component="span"
                      direction="row"
                      sx={dialogLayout.playerLabel}
                    >
                      <Palette size={controlSizes.smallIcon} />
                      Player appearance
                    </Stack>
                    <Typography
                      component="span"
                      sx={dialogLayout.playerDescription}
                    >
                      Change what learners see.
                    </Typography>
                  </Stack>
                </Button>
              </Box>
            )}
          </Box>
          {stage === 'ready' && lessons.length > 0 && (
            <Stack spacing={1}>
              <Typography sx={dialogLayout.exportSection}>
                Lessons in this file
              </Typography>
              <List
                dense
                disablePadding
                aria-label="Lessons in this file"
                sx={dialogLayout.exportCard}
              >
                {lessons.map((lesson, index) => (
                  <ListItem
                    key={index}
                    divider={index < lessons.length - 1}
                    sx={dialogLayout.exportLesson}
                  >
                    <Typography variant="body2" color="text.primary">
                      {lesson.auName}
                    </Typography>
                    {destination &&
                      (lesson.rangeosScenarioName ||
                        lesson.rangeosScenarioUUID) && (
                        <Typography variant="caption">Lab link</Typography>
                      )}
                    <Typography sx={dialogLayout.exportCount}>
                      {count(lesson.slides?.length ?? 0, 'slide')}
                    </Typography>
                  </ListItem>
                ))}
              </List>
              {destination &&
                lessons.some(
                  (lesson) =>
                    lesson.rangeosScenarioName || lesson.rangeosScenarioUUID,
                ) && (
                  <Typography variant="body2">
                    After saving the file, you can link the marked lessons to{' '}
                    {destination}.
                  </Typography>
                )}
            </Stack>
          )}
        </Stack>
      </Grid>
      {typeof stage === 'object' && (
        <Grid size={12}>
          <Stack spacing={2}>
            <Typography>
              {stage.saved === 'previous'
                ? 'Retry links for the previous export.'
                : stage.saved === 'started'
                  ? 'Download started. Check that the file is saved before linking labs.'
                  : 'Course saved to ' + stage.saved.filePath}
            </Typography>
            <Typography variant="h6">Link labs to {destination}?</Typography>
            <List dense disablePadding>
              {stage.lessons.map((lesson, index) => (
                <ListItem key={index} disableGutters>
                  {lesson}
                </ListItem>
              ))}
            </List>
            <Stack direction="row" spacing={1} justifyContent="flex-end">
              <Button type="button" autoFocus onClick={() => answer(false)}>
                Skip links
              </Button>
              <Button
                type="button"
                variant="contained"
                onClick={() => answer(true)}
              >
                Link labs
              </Button>
            </Stack>
          </Stack>
        </Grid>
      )}
      {(stage === 'building' || stage === 'linking') && (
        <Grid size={12}>
          <Box role="status">
            <Typography>
              {stage === 'building'
                ? 'Preparing the cmi5 file…'
                : 'Linking labs…'}
            </Typography>
            <LinearProgress />
          </Box>
        </Grid>
      )}
    </>
  );
  return (
    <ModalDialog
      inset={false}
      hideCloseButton={stage === 'building' || stage === 'linking'}
      testId={downloadCmi5ZipModalId}
      buttons={[]}
      title={
        <Stack
          component="span"
          direction="row"
          alignItems="center"
          sx={dialogLayout.exportHeading}
        >
          <Box component="span" sx={dialogLayout.exportIcon}>
            <Package size={dialogLayout.exportGlyph} />
          </Box>
          <Stack component="span">
            <span>Export course</span>
            {title && (
              <Typography component="span" sx={dialogLayout.exportDetail}>
                {title}
              </Typography>
            )}
          </Stack>
        </Stack>
      }
      onDismiss={stage === 'ready' ? handleCloseModal : undefined}
      dialogContentProps={{ sx: dialogLayout.exportWindow }}
      dialogProps={{
        open: modalObj.type === downloadCmi5ZipModalId,
        fullWidth: true,
        slotProps: {
          paper: { sx: { width: dialogLayout.exportWidth, maxWidth: '100%' } },
        },
        onClose: (_event, reason) => {
          if (reason !== 'escapeKeyDown') return;
          if (typeof stage === 'object') answer(false);
          else if (stage === 'ready') handleCloseModal();
        },
      }}
      maxWidth={false}
    >
      <FormControlUIProvider>
        <MiniForm
          dataCache={initial}
          doAction={exportCourse}
          formWidth="100%"
          formSxProps={dialogLayout.exportForm}
          getFormFields={pullFormFields}
          submitButtonText="Export"
          shouldDisplaySave={stage === 'ready'}
          onCancel={handleCloseModal}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default DownloadCmi5ZipForm;
