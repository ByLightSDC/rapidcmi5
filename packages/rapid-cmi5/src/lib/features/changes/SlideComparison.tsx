import { Box, Paper, Typography } from '@mui/material';
import Markdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { ErrorBoundary } from '../../design-tools/rapidcmi5_mdx/editors/ErrorBoundary';
import { slideMarkdown } from './slideMarkdown';

export interface SlideVersion {
  readonly version: string;
  readonly path: string;
  readonly text: string;
}

export interface ComparisonSide {
  readonly label: string;
  readonly slide: SlideVersion | null;
}

export interface SlideComparisonProps {
  readonly left: ComparisonSide;
  readonly right: ComparisonSide;
  readonly readFile: (
    version: string,
    path: string,
  ) => Promise<Uint8Array | null>;
}

function Slide({
  slide,
  readFile,
}: {
  slide: SlideVersion;
  readFile: SlideComparisonProps['readFile'];
}) {
  const { directives, passiveOnly, components } = slideMarkdown(
    slide,
    readFile,
  );
  const body = slide.text.replace(
    /^\uFEFF?---\r?\n[\w-]+:(?=\s)[\s\S]*?\r?\n---(?:\r?\n|$)/,
    '',
  );
  return (
    <ErrorBoundary resetKey={slide.text} fallback={<pre>{slide.text}</pre>}>
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath, remarkDirective, directives]}
        rehypePlugins={[rehypeRaw, passiveOnly]}
        components={components}
      >
        {body}
      </Markdown>
      <details>
        <summary>View slide text</summary>
        <pre>{slide.text}</pre>
      </details>
    </ErrorBoundary>
  );
}

function Side({
  label,
  slide,
  readFile,
}: ComparisonSide & Pick<SlideComparisonProps, 'readFile'>) {
  return (
    <Paper
      component="section"
      aria-label={label}
      variant="outlined"
      sx={{
        minWidth: 0,
        overflow: 'auto',
        overflowWrap: 'anywhere',
        p: 2,
        '& pre': { whiteSpace: 'pre-wrap' },
        '& th, & td': { border: 1, borderColor: 'divider', p: 1 },
        '& table': { borderCollapse: 'collapse' },
        '& summary': { cursor: 'pointer', color: 'text.secondary', mt: 2 },
      }}
    >
      <Typography variant="subtitle2" color="text.secondary">
        {label}
      </Typography>
      {!slide ? (
        'No slide in this version'
      ) : !slide.text.trim() ? (
        'Empty slide'
      ) : (
        <Slide slide={slide} readFile={readFile} />
      )}
    </Paper>
  );
}

export function SlideComparison({
  left,
  right,
  readFile,
}: SlideComparisonProps) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 22rem), 1fr))',
        gap: 2,
      }}
    >
      <Side {...left} readFile={readFile} />
      <Side {...right} readFile={readFile} />
    </Box>
  );
}
