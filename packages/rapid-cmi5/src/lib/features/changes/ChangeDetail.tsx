import {
  Box,
  Button,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { reviewLayout } from '@rapid-cmi5/ui';
import { useContext, useState } from 'react';
import { useRC5Prompts } from '../../state/dialogs/useRC5Prompts';
import { GitContext } from '../../state/session/GitContext';
import type { ChangeRow } from '../../services/git/projectChanges';
import { changeNames, changeTitle, type SelectedChange } from './ChangeList';
import { SlideComparison } from './SlideComparison';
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
      if (name !== 'courseTheme')
        return [
          {
            label: label.startsWith('Another setting (') ? name : label,
            before,
            after,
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

export function ChangeDetail({
  item,
  commit,
  revision,
}: {
  item: SelectedChange;
  commit: string | null;
  revision: number;
}) {
  const { row, course, lesson } = item;
  const { promptChangeCourse } = useRC5Prompts();
  const { readVersion } = useContext(GitContext);
  const { before, after } = row;
  const settings = settingValues(row);
  const title = changeTitle(row);
  const slide = row.kind === 'slide';
  // A new or removed item has no single changes to count.
  const whole =
    !slide &&
    row.changes.find((change) => change === 'added' || change === 'removed');
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const frame = useContext(ChangesPanelContext);
  const [temporary, setTemporary] = useState<boolean>();
  const narrow = width !== undefined && width < reviewLayout.comparisonMinWidth;
  const inline = narrow || (temporary ?? frame?.inlineChanges ?? false);
  const switchable =
    !narrow && (slide ? !!before && !!after : !!settings.length);
  const header = (count: number, kind?: 'lines' | 'spaces') => (
    <>
      <Stack direction="row" alignItems="center" gap={1.5}>
        <Stack
          direction={narrow ? 'column' : 'row'}
          alignItems={narrow ? 'flex-start' : 'center'}
          gap={narrow ? 0.5 : 1.5}
          sx={{ minWidth: 0, flex: 1 }}
        >
          <Typography component="h1" sx={reviewLayout.heading} title={row.path}>
            {title}
          </Typography>
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ flexShrink: 0 }}
          >
            {whole
              ? changeNames[whole]
              : kind === 'spaces'
                ? 'Only spaces and blank lines differ'
                : kind === 'lines'
                  ? count === 1
                    ? '1 line differs'
                    : count + ' lines differ'
                  : count === 1
                    ? '1 change'
                    : count + ' changes'}
          </Typography>
        </Stack>
        {switchable && (
          <ToggleButtonGroup
            size="small"
            exclusive
            aria-label="Comparison view"
            value={inline ? 'inline' : 'side'}
            onChange={(_, value) => {
              if (!value) return;
              const choice = value === 'inline';
              setTemporary(frame?.saveInline(choice) ? undefined : choice);
            }}
          >
            <ToggleButton value="side">Side by side</ToggleButton>
            <ToggleButton value="inline">Inline</ToggleButton>
          </ToggleButtonGroup>
        )}
        {slide && lesson && course && after && (
          <Button
            variant="outlined"
            sx={{ flexShrink: 0 }}
            onClick={() =>
              promptChangeCourse(course.path, {
                lessonPath: lesson.path,
                slidePath: after.path,
                shownText: after.text,
              })
            }
          >
            Open slide
          </Button>
        )}
      </Stack>
      {row.kind === 'lesson' && <Typography>Lesson “{row.title}”.</Typography>}
      {row.kind === 'block' && (
        <Typography>Lesson group “{row.title}”.</Typography>
      )}
      {row.kind === 'course' && (row.oldTitle || !settings.length) && (
        <Typography>{row.title}</Typography>
      )}
      {row.oldTitle && (
        <Typography>Its earlier name is “{row.oldTitle}”.</Typography>
      )}
      {row.from && <Typography>Moved from “{row.from}”.</Typography>}
      {row.changes.includes('order') && <Typography>Order changed.</Typography>}
      {row.settings
        ?.filter(
          (label) =>
            !row.settingChanges?.some((value) => value.label === label),
        )
        .map((label) => <Typography key={label}>{label} changed.</Typography>)}
    </>
  );
  const knownSettings = settings.flatMap(({ label, known, before, after }) => {
    const previous = inWords(before),
      current = inWords(after);
    return known &&
      previous !== null &&
      current !== null &&
      previous !== current
      ? [{ label, previous, current }]
      : [];
  });
  return (
    <Stack ref={ref} spacing={2} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      {!slide && header(settings.length || 1)}
      {settings
        .filter(
          (item) => !knownSettings.some((value) => value.label === item.label),
        )
        .map(({ label }) => (
          <Typography key={label}>{label} changed.</Typography>
        ))}
      {!!knownSettings.length &&
        (inline ? (
          <Box sx={{ ...reviewLayout.card, ...reviewLayout.slide }}>
            {knownSettings.map(({ label, previous, current }) => (
              <Box className="changed-block mixed" key={label}>
                {label}:{' '}
                <del>
                  <span className="change-label">Removed </span>
                  {previous}
                </del>{' '}
                <mark>
                  <span className="change-label">Added </span>
                  {current}
                </mark>
              </Box>
            ))}
          </Box>
        ) : (
          <Box sx={reviewLayout.choices}>
            {['Last commit', 'Now'].map((side, index) => (
              <Box
                key={side}
                sx={{
                  ...reviewLayout.card,
                  ...reviewLayout.slide,
                  ...(index ? reviewLayout.added : reviewLayout.removed),
                }}
              >
                <Typography variant="body2" color="text.secondary">
                  {side}
                </Typography>
                {knownSettings.map(({ label, previous, current }) => (
                  <Box key={label} className="changed-block">
                    <span>{label}</span>:{' '}
                    {index ? (
                      <mark>
                        <span className="change-label">Added </span>
                        {current}
                      </mark>
                    ) : (
                      <del>
                        <span className="change-label">Removed </span>
                        {previous}
                      </del>
                    )}
                  </Box>
                ))}
              </Box>
            ))}
          </Box>
        ))}
      {slide && (
        <SlideComparison
          single
          header={header}
          inline={inline}
          key={revision}
          left={{
            label: after ? 'Last commit' : 'Removed slide · Last commit',
            slide: before && { ...before, version: commit ?? '' },
          }}
          right={{
            label: before ? 'Now' : 'New slide · Now',
            slide: after && { ...after, version: 'current' },
          }}
          readFile={readVersion}
        />
      )}
      {row.kind === 'file' && (
        <Typography variant="body2" color="text.secondary">
          {row.path}
        </Typography>
      )}
    </Stack>
  );
}
