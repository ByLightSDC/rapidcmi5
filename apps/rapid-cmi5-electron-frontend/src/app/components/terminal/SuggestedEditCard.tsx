import { useMemo, useRef } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import type { SuggestedEdit } from '@rapid-cmi5/react-editor';
import { aiPanelLayout, getChangedLines } from '@rapid-cmi5/ui';

const introduction =
  'The assistant suggests edits here. Commands that you always allow in Codex can still change files.';

// These characters are invisible or change the reading direction, so a text
// could show something else than Apply puts in. Only an emoji may choose its
// style and join its parts with two of them.
const emoji = '[\\p{Extended_Pictographic}\\p{Emoji_Modifier}]';
const hiddenCharacters = new RegExp(
  `(?![\\n\\t])(?!(?<=${emoji})\\u{FE0F})` +
    `(?!(?<=${emoji}\\u{FE0F}?)\\u{200D}\\p{Extended_Pictographic})` +
    '([\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Default_Ignorable_Code_Point}\\u{2800}])',
  'u',
);

/** Marks each character that the author would not see, and writes its code. */
function Visible({ text }: { text: string }) {
  // The split puts the characters that it finds at the odd places.
  const parts = text.replace(/\r\n?/g, '\n').split(hiddenCharacters);
  return parts.map((part, index) => {
    if (index % 2 === 0) return part;
    const code = part.codePointAt(0)?.toString(16).toUpperCase();
    return <mark key={index}>{`[U+${code?.padStart(4, '0')}]`}</mark>;
  });
}

const sentences = {
  waiting: 'Your slide has not changed.',
  elsewhere: 'Open that slide in the Visual Designer to apply the edit.',
  stale:
    'This slide changed after the assistant read it. Ask it to read the slide again.',
};

function Status({ edit }: { edit: SuggestedEdit }) {
  const isApplied = edit.state === 'applied';
  return (
    <>
      {edit.hasReplacedEarlier &&
        !isApplied &&
        'The assistant replaced its earlier suggestion. '}
      {isApplied ? 'Applied to “' : 'For “'}
      <Visible text={edit.slideTitle} />
      {edit.state === 'applied'
        ? `”.${edit.isUnsaved ? ' Not saved yet.' : ''}`
        : `”. ${sentences[edit.state]}`}
      {edit.problem && ` ${edit.problem}`}
    </>
  );
}

function Lines({ label, lines }: { label: string; lines: string[] }) {
  return (
    <Box sx={{ mb: 1 }}>
      <Typography variant="caption" component="h4" color="text.secondary">
        {label}
      </Typography>
      {lines.length > 0 ? (
        <Box
          component="pre"
          sx={{
            m: 0,
            ...aiPanelLayout.sample,
            fontSize: aiPanelLayout.lineSize,
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
          }}
        >
          <Visible text={lines.join('\n')} />
        </Box>
      ) : (
        <Typography variant="body2">Nothing</Typography>
      )}
    </Box>
  );
}

function Changes({ before, after }: { before: string; after: string }) {
  const changes = useMemo(
    () => getChangedLines(before, after),
    [before, after],
  );
  return (
    <>
      {changes.length === 0 && (
        <Typography variant="body2">Only the line ends change.</Typography>
      )}
      {changes.map((change, index) => (
        <Box key={index} sx={{ mb: 1.5 }}>
          <Lines label="Before" lines={change.before} />
          <Lines label="After" lines={change.after} />
        </Box>
      ))}
      <details>
        <Typography variant="body2" component="summary">
          Show the whole text
        </Typography>
        <Lines label="After" lines={after.split('\n')} />
      </details>
    </>
  );
}

/** Shows the edit that the assistant suggests. Only its buttons change a slide. */
export function SuggestedEditCard({ edit }: { edit: SuggestedEdit | null }) {
  const status = useRef<HTMLDivElement>(null);
  // The pressed button can go away, and a key that is still held down must not
  // press the next one.
  const press = (action: () => void) => () => {
    status.current?.focus();
    action();
  };

  return (
    <Paper
      square
      elevation={0}
      role="region"
      aria-label={edit ? 'Suggested edit' : 'Assistant'}
      sx={{
        flex: '0 1 auto',
        minHeight: 0,
        maxHeight: '65%',
        overflow: 'auto',
        overflowWrap: 'anywhere',
        display: 'flex',
        flexDirection: 'column',
        ...aiPanelLayout.card,
      }}
    >
      {edit && (
        <Typography variant="subtitle2" component="h3">
          Suggested edit
        </Typography>
      )}
      {/* It stays on the page, so that each new sentence is announced. */}
      <Typography
        ref={status}
        role="status"
        tabIndex={-1}
        variant="body2"
        component="div"
        sx={{ outline: 'none', ...(!edit && aiPanelLayout.sample) }}
      >
        {edit ? <Status edit={edit} /> : introduction}
      </Typography>
      {edit && (
        <>
          {edit.state !== 'applied' && (
            <Box
              key={edit.id}
              tabIndex={0}
              role="group"
              aria-label="Changed lines"
              sx={{
                flex: '1 1 auto',
                minHeight: aiPanelLayout.minimumChanges,
                overflow: 'auto',
                my: 0.5,
              }}
            >
              <Typography
                variant="caption"
                component="p"
                color="text.secondary"
              >
                This suggestion changes nothing until you press Apply.
              </Typography>
              <Changes before={edit.before} after={edit.after} />
            </Box>
          )}
          {/* A press that began on another edit must not end on this one. */}
          <Box
            key={`${edit.id} actions`}
            sx={{ flex: '0 0 auto', display: 'flex', gap: 1, mt: 0.5 }}
          >
            {edit.state === 'waiting' && (
              <Button
                size="small"
                variant="contained"
                disabled={!edit.canApply}
                onClick={press(edit.apply)}
              >
                Apply
              </Button>
            )}
            {edit.state === 'applied' && edit.canUndo && (
              <Button
                size="small"
                variant="outlined"
                onClick={press(edit.undo)}
              >
                Take back
              </Button>
            )}
            <Button size="small" onClick={press(edit.close)}>
              {edit.state === 'waiting' || edit.state === 'elsewhere'
                ? 'Decline'
                : 'Close'}
            </Button>
          </Box>
        </>
      )}
    </Paper>
  );
}
