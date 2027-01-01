import {
  Box,
  Button,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { ChangedBlock, reviewLayout } from '@rapid-cmi5/ui';
import { useContext, useMemo, useState, type ReactNode } from 'react';
import { useRC5Prompts } from '../../state/dialogs/useRC5Prompts';
import { GitContext } from '../../state/session/GitContext';
import { moveOnName } from '../../services/course/moveOnCriteria';
import type { TextPlace } from '../../state/dialogs/CourseBuilderTypes';
import type { ChangeRow } from '../../services/git/projectChanges';
import { changeNames, changeTitle, type SelectedChange } from './ChangeList';
import { ChangeText, Marked, type Change } from './changeMarks';
import { ChangesPage } from './ChangesPage';
import { ChangeSteps, stepsOf } from './ChangeSteps';
import { ScrollMarks } from './ScrollMarks';
import { ComparedSlide } from './SlideComparison';
import { useComparison } from './useComparison';
import { useElementWidth } from '../../hooks/useElementWidth';
import { ChangesPanelContext } from './ChangesPanelContext';

const appearance: Record<string, string> = {
  contentWidth: 'Content width',
  blockPadding: 'Block padding',
  blockPaddingCustomValue: 'Custom padding',
  defaultAlignment: 'Default alignment',
  defaultActivityAlignment: 'Default activity alignment',
  playerTitle: 'Player title',
};
const sizes = new Map([
  ['none', 'None'],
  ['small', 'Small'],
  ['medium', 'Medium'],
  ['large', 'Large'],
  ['custom', 'Custom'],
]);
const fields = (value: unknown) =>
  typeof value === 'object' && value && !Array.isArray(value)
    ? Object.entries(value)
    : [];

function settingValues(row: ChangeRow) {
  return (row.settingChanges ?? []).flatMap(
    ({ name, label, before, after }) => {
      const display = (value: unknown) =>
        name === 'moveOnCriteria' ? moveOnName(value) : value;
      if (name !== 'courseTheme')
        return [
          {
            label: label.startsWith('Another setting (') ? name : label,
            before: display(before),
            after: display(after),
            known:
              !label.startsWith('Another setting (') && name !== 'remoteGitUrl',
          },
        ];
      const old = new Map(fields(before)),
        current = new Map(fields(after));
      return Array.from(new Set([...old.keys(), ...current.keys()])).flatMap(
        (key) => {
          if (JSON.stringify(old.get(key)) === JSON.stringify(current.get(key)))
            return [];
          const display = (value: unknown) =>
            key === 'contentWidth' || key === 'blockPadding'
              ? (sizes.get(String(value ?? 'none')) ?? null)
              : value;
          return [
            {
              label: Object.prototype.hasOwnProperty.call(appearance, key)
                ? appearance[key]
                : key,
              before: display(old.get(key)),
              after: display(current.get(key)),
              known: Object.prototype.hasOwnProperty.call(appearance, key),
            },
          ];
        },
      );
    },
  );
}

function inWords(value: unknown) {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value === undefined || value === '') return 'Not set';
  if (typeof value === 'number' || typeof value === 'string')
    return String(value);
  return null;
}

interface Setting extends Change {
  label: string;
}

/** The settings that have a value in words before and now. */
function knownSettings(settings: ReturnType<typeof settingValues>) {
  return settings.flatMap(({ label, known, before, after }): Setting[] => {
    const left = inWords(before),
      right = inWords(after);
    return known && left !== null && right !== null && left !== right
      ? [{ label, left, right }]
      : [];
  });
}

/** One setting per row, in both of its versions or in one. */
function SettingRows({
  settings,
  sides,
}: {
  settings: readonly Setting[];
  sides: readonly ('left' | 'right')[];
}) {
  return settings.map((change) => (
    <ChangedBlock
      key={change.label}
      kind={sides.includes('right') ? 'added' : 'removed'}
    >
      <p>
        {change.label}:{' '}
        {sides.map((side, i) => (
          <span key={side}>
            {!!i && ' '}
            <Marked change={change} isOld={side === 'left'}>
              {change[side]}
            </Marked>
          </span>
        ))}
      </p>
    </ChangedBlock>
  ));
}

/** Where the author is: a change of this item, counted from either end. */
export interface Place {
  /** Without a number the author has only opened the item. */
  number?: number;
  isFromEnd?: boolean;
}

/** One item of the list with its changes, below a header that leads through them. */
export function ChangeDetail({
  item,
  commit,
  revision,
  back,
  place,
  onStep,
  onPreviousItem,
  onNextItem,
}: {
  item: SelectedChange;
  commit: string | null;
  revision: number;
  /** Leads back to the list where it is not beside the item. */
  back?: ReactNode;
  place: Place;
  onStep: (number: number | undefined) => void;
  onPreviousItem?: () => void;
  onNextItem?: () => void;
}) {
  const { row, course, lesson } = item;
  const { promptChangeCourse } = useRC5Prompts();
  const { readVersion } = useContext(GitContext);
  const { before, after } = row;
  const title = changeTitle(row);
  const slide = row.kind === 'slide';
  const settings = useMemo(() => settingValues(row), [row]);
  const known = useMemo(() => knownSettings(settings), [settings]);
  const left = useMemo(
    () => (slide && before ? { ...before, version: commit ?? '' } : null),
    [before, commit, slide],
  );
  const right = useMemo(
    () => (slide && after ? { ...after, version: 'current' } : null),
    [after, slide],
  );
  const comparison = useComparison(left, right, readVersion, true);
  const changes = slide ? comparison.changes : known;
  const { length } = changes;
  const number = place.isFromEnd ? length - 1 : place.number;
  // The change that the author was at can be gone by now.
  const shown =
    place.number === undefined || number === undefined
      ? undefined
      : changes[number];
  const current = shown && number;
  // A new or removed item has no single changes to show.
  const whole =
    !slide &&
    row.changes.find((change) => change === 'added' || change === 'removed');

  const { ref, width } = useElementWidth<HTMLDivElement>();
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const frame = useContext(ChangesPanelContext);
  const [temporary, setTemporary] = useState<boolean>();
  const narrow = width !== undefined && width < reviewLayout.comparisonMinWidth;
  const inline = narrow || (temporary ?? frame?.inlineChanges ?? true);
  const switchable = !narrow && (slide || !!known.length);
  const open =
    slide && lesson && course && after
      ? (cursor?: TextPlace) =>
          promptChangeCourse(course.path, {
            lessonPath: lesson.path,
            slidePath: after.path,
            shownText: after.text,
            cursor,
          })
      : undefined;
  const heading = (
    <Typography
      component="h1"
      sx={{ ...reviewLayout.title, ...(back && reviewLayout.ownRow) }}
      title={row.path}
    >
      {title}
    </Typography>
  );
  const notes = [
    whole && changeNames[whole] + '.',
    row.kind === 'lesson' && `Lesson “${row.title}”.`,
    row.kind === 'block' && `Lesson group “${row.title}”.`,
    row.kind === 'course' && (row.oldTitle || !settings.length) && row.title,
    row.oldTitle && `Its earlier name is “${row.oldTitle}”.`,
    row.from && `Moved from “${row.from}”.`,
    row.changes.includes('order') && 'Order changed.',
    ...(row.settings ?? [])
      .filter(
        (label) => !row.settingChanges?.some((value) => value.label === label),
      )
      .map((label) => `${label} changed.`),
    ...settings
      .filter(({ label }) => !known.some((value) => value.label === label))
      .map(({ label }) => `${label} changed.`),
    row.kind === 'file' && row.path,
  ].filter((note) => typeof note === 'string');
  const facts = !!notes.length && (
    <Stack spacing={1} sx={reviewLayout.facts}>
      {notes.map((note) => (
        <Typography key={note} variant="body2">
          {note}
        </Typography>
      ))}
    </Stack>
  );
  const shared = {
    current,
    onSelect: onStep,
  };
  return (
    <Stack ref={ref} sx={reviewLayout.item}>
      <Box sx={reviewLayout.header}>
        {back || heading}
        <ChangeSteps
          {...stepsOf({
            length,
            current,
            select: onStep,
            onPreviousSlide: onPreviousItem,
            onNextSlide: onNextItem,
          })}
          length={length}
          current={current}
          description={
            shown ? (
              <>
                <ChangeText change={shown} />. {title}
              </>
            ) : (
              // Without numbered changes, the lines above the item say what changed.
              !length &&
              [title + '.', comparison.note, ...notes].filter(Boolean).join(' ')
            )
          }
        />
        {switchable && (
          <ToggleButtonGroup
            size="small"
            exclusive
            aria-label="Comparison view"
            sx={reviewLayout.view}
            value={inline ? 'inline' : 'side'}
            onChange={(_, value) => {
              if (!value) return;
              const choice = value === 'inline';
              setTemporary(frame?.saveInline(choice) ? undefined : choice);
            }}
          >
            <ToggleButton value="inline">Inline</ToggleButton>
            <ToggleButton value="side">Side by side</ToggleButton>
          </ToggleButtonGroup>
        )}
        {open && (
          <Button variant="outlined" size="small" onClick={() => open()}>
            Open slide
          </Button>
        )}
        {back && heading}
      </Box>
      <Box sx={reviewLayout.frame}>
        {/* A new item starts at its top. */}
        <Box
          key={row.id}
          ref={setScroller}
          data-scroller
          sx={reviewLayout.scroller}
        >
          {facts}
          {slide ? (
            <ComparedSlide
              {...shared}
              comparison={comparison}
              inline={inline}
              revision={revision}
              onEdit={open}
              left={{
                label: 'Last commit',
                slide: left,
                missing: 'Not in the last commit',
              }}
              right={{
                label: 'Now',
                slide: right,
                missing: 'No longer in the course',
              }}
            />
          ) : (
            !!known.length && (
              <ChangesPage
                {...shared}
                changes={known}
                isWide={!inline}
                viewKey={[row.id, revision, inline].join()}
              >
                {inline ? (
                  <Box sx={reviewLayout.slide}>
                    <SettingRows settings={known} sides={['left', 'right']} />
                  </Box>
                ) : (
                  <Box sx={reviewLayout.sides}>
                    {(['left', 'right'] as const).map((side) => (
                      <Box
                        key={side}
                        component="section"
                        aria-label={side === 'left' ? 'Last commit' : 'Now'}
                        sx={reviewLayout.slide}
                      >
                        <Typography component="p" sx={reviewLayout.caption}>
                          {side === 'left' ? 'Last commit' : 'Now'}
                        </Typography>
                        <SettingRows settings={known} sides={[side]} />
                      </Box>
                    ))}
                  </Box>
                )}
              </ChangesPage>
            )
          )}
        </Box>
        <ScrollMarks scroller={scroller} />
      </Box>
    </Stack>
  );
}
