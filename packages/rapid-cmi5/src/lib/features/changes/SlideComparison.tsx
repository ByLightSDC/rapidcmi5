import { Box, Paper, Typography } from '@mui/material';
import { useMemo, type ReactNode } from 'react';
import { reviewLayout } from '@rapid-cmi5/ui';
import Markdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { ErrorBoundary } from '../../design-tools/rapidcmi5_mdx/editors/ErrorBoundary';
import { compareText, type TextRun } from './compareText';
import { slideMarkdown } from './slideMarkdown';

export interface SlideVersion {
  readonly version: string;
  readonly path: string;
  readonly text: string;
}

export interface ComparisonSide {
  readonly label: string;
  readonly action?: ReactNode;
  readonly slide: SlideVersion | null;
}

export interface SlideComparisonProps {
  readonly left: ComparisonSide;
  readonly right: ComparisonSide;
  /**
   * Returns the picture bytes of one version, or null when it has no such file.
   * Pass the same function on every render. A new function reads every picture again.
   */
  readonly readFile: (
    version: string,
    path: string,
  ) => Promise<Uint8Array | null>;
}

export function SlidePreview({
  slide: { version, path, text },
  readFile,
}: {
  slide: SlideVersion;
  readFile: SlideComparisonProps['readFile'];
}) {
  // New renderers would replace every picture and read it again.
  const drawing = useMemo(() => {
    const { directives, passiveOnly, components } = slideMarkdown(
      { version, path, text },
      readFile,
    );
    return (
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath, remarkDirective, directives]}
        rehypePlugins={[rehypeRaw, passiveOnly]}
        components={components}
        // Addresses are only shown or checked by SlidePicture, so none is hidden here.
        urlTransform={(url) => url}
      >
        {text.replace(
          /^\uFEFF?---\r?\n[\w-]+:(?=\s)[\s\S]*?\r?\n---(?:\r?\n|$)/,
          '',
        )}
      </Markdown>
    );
  }, [version, path, text, readFile]);
  return (
    <ErrorBoundary resetKey={text} fallback={<pre>{text}</pre>}>
      {drawing}
    </ErrorBoundary>
  );
}

interface SlideTextProps {
  side: 'left' | 'right';
  source: string;
  summary: string;
  differs: boolean;
  /** Nothing when the texts are too long to say which lines differ. */
  runs?: readonly TextRun[];
}

function SlideText({ side, source, summary, differs, runs }: SlideTextProps) {
  return (
    <details open={differs}>
      <summary>{summary}</summary>
      <pre>
        {!runs
          ? source
          : runs.map(({ lines, ...run }, index) => {
              const text = run[side];
              if (!lines) return text;
              if (text) return <mark key={index}>{text}</mark>;
              return (
                <em key={index}>
                  {lines === 1 ? '1 line' : lines + ' lines'} only in the other
                  version
                </em>
              );
            })}
      </pre>
    </details>
  );
}

function Side({
  label,
  action,
  slide,
  readFile,
  textKey,
  ...text
}: ComparisonSide &
  Pick<SlideComparisonProps, 'readFile'> &
  Omit<SlideTextProps, 'source'> & { textKey: string }) {
  const empty = !slide?.text.trim();
  return (
    <Paper
      component="section"
      aria-label={label}
      variant="outlined"
      sx={{
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'auto',
        overflowWrap: 'anywhere',
        p: 2,
        '& pre': { whiteSpace: 'pre-wrap' },
        '& th, & td': { border: 1, borderColor: 'divider', p: 1 },
        '& table': { borderCollapse: 'collapse' },
        '& summary': { cursor: 'pointer', color: 'text.secondary', mt: 2 },
        '& details mark, & details em': {
          display: 'block',
          borderLeft: 3,
          borderColor: 'warning.main',
          pl: 1,
        },
        '& details mark': { bgcolor: 'action.selected', color: 'inherit' },
        '& details em': { color: 'text.secondary', userSelect: 'none' },
      }}
    >
      <Typography variant="subtitle2" color="text.secondary">
        {label}
      </Typography>
      {!slide ? (
        'No slide in this version'
      ) : empty ? (
        'Empty slide'
      ) : (
        <SlidePreview slide={slide} readFile={readFile} />
      )}
      {slide && (!empty || text.differs) && (
        <SlideText key={textKey} source={slide.text} {...text} />
      )}
      {action}
    </Paper>
  );
}

export function SlideComparison({
  left,
  right,
  readFile,
}: SlideComparisonProps) {
  const leftText = left.slide?.text;
  const rightText = right.slide?.text;
  const text = useMemo(() => {
    // A slide that only one version has is new or removed as a whole.
    const compared = compareText(
      leftText ?? rightText ?? '',
      rightText ?? leftText ?? '',
    );
    // Another pair of texts opens again after the reader closed the last one.
    const textKey = JSON.stringify([leftText, rightText]);
    if (!compared)
      return {
        textKey,
        differs: true,
        summary: 'Slide text differs · detailed comparison unavailable',
      };
    const { lines, lineBreaks, runs } = compared;
    const summary = ['View slide text'];
    if (lines)
      summary.push(lines === 1 ? '1 line differs' : lines + ' lines differ');
    if (lineBreaks) summary.push('line breaks differ');
    return {
      textKey,
      differs: summary.length > 1,
      summary: summary.join(' · '),
      runs,
    };
  }, [leftText, rightText]);
  return (
    <Box sx={reviewLayout.choices}>
      <Side side="left" {...left} {...text} readFile={readFile} />
      <Side side="right" {...right} {...text} readFile={readFile} />
    </Box>
  );
}
