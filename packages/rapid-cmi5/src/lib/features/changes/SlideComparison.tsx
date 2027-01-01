import { Box, Button, Paper, Typography } from '@mui/material';
import {
  Children,
  Fragment,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { reviewLayout, withLineFeeds } from '@rapid-cmi5/ui';
import renderMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { ErrorBoundary } from '../../design-tools/rapidcmi5_mdx/editors/ErrorBoundary';
import { compareText, type TextRun } from './compareText';
import {
  compareBlocks,
  ComparingChoices,
  coversText,
  type Block,
  type ComparisonRow,
} from './compareBlocks';
import { DiagramCode } from './ComparedDiagram';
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
  readonly single?: boolean;
  readonly alternatives?: boolean;
  readonly afterCards?: ReactNode;
  readonly inline?: boolean;
  /** Gets what the number counts when that is not the changes on the slide. */
  readonly header?: (count: number, kind?: 'lines' | 'spaces') => ReactNode;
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

type Reader = SlideComparisonProps['readFile'];

interface DrawnSlide {
  blocks: Block[];
  /** The text without spaces and blank lines that change nothing on the slide. */
  quietText?: string;
}

/** Parse the complete slide so references and directives keep their context on either side. */
function renderBlocks(
  slide: SlideVersion | null,
  readFile: Reader,
): DrawnSlide {
  if (!slide || !slide.text.trim()) return { blocks: [] };
  const { directives, passiveOnly, components, sources, cards, getQuietText } =
    slideMarkdown(slide, readFile);
  const body = slide.text.replace(
    /^\uFEFF?---\r?\n[\w-]+:(?=\s)[\s\S]*?\r?\n---(?:\r?\n|$)/,
    '',
  );
  const skipped = slide.text.length - body.length;
  try {
    const result = renderMarkdown({
      remarkPlugins: [remarkGfm, remarkMath, remarkDirective, directives],
      rehypePlugins: [rehypeRaw, passiveOnly],
      components,
      urlTransform: (url) => url,
      children: body,
    });
    const nodes = Children.toArray(result.props.children).filter(
      (child) => typeof child !== 'string' || child.trim(),
    );
    const quietBody = getQuietText();
    const blocks = nodes.map((content, i): Block => {
      const { source = slide.text, start, end } = sources[i] ?? {};
      return {
        content: cards.get(i) ?? content,
        quiz: cards.has(i),
        source,
        range:
          start !== undefined && end !== undefined
            ? [start + skipped, end + skipped]
            : undefined,
      };
    });
    return {
      blocks,
      quietText:
        quietBody === undefined
          ? undefined
          : withLineFeeds(slide.text.slice(0, skipped) + quietBody),
    };
  } catch {
    return {
      blocks: [{ content: <pre>{slide.text}</pre>, source: slide.text }],
    };
  }
}

export function SlidePreview({
  slide,
  readFile,
}: {
  slide: SlideVersion;
  readFile: Reader;
}) {
  const { version, path, text } = slide;
  const { blocks } = useMemo(
    () => renderBlocks({ version, path, text }, readFile),
    [version, path, text, readFile],
  );
  return (
    <ErrorBoundary resetKey={text} fallback={<pre>{text}</pre>}>
      {blocks.map((block, i) => (
        <Fragment key={i}>{block.content}</Fragment>
      ))}
    </ErrorBoundary>
  );
}

function Source({
  side,
  source,
  runs,
  label,
}: {
  side: 'left' | 'right';
  source: string;
  label: string;
  runs?: readonly TextRun[];
}) {
  return (
    <Box sx={reviewLayout.card}>
      <Typography variant="caption">{label}</Typography>
      <pre aria-label={label + ' text'}>
        {!runs
          ? source
          : runs.map(({ lines, ...run }, index) => {
              const text = run[side];
              if (!lines) return text;
              return text ? (
                <mark key={index}>{text}</mark>
              ) : (
                <em key={index}>
                  {lines === 1 ? '1 line' : lines + ' lines'} only in the other
                  version
                </em>
              );
            })}
      </pre>
    </Box>
  );
}

function Side({
  side,
  label,
  action,
  slide,
  rows,
  onCrash,
}: ComparisonSide & {
  side: 'before' | 'after';
  rows: ComparisonRow[];
  onCrash: () => void;
}) {
  const removed = side === 'before';
  const different = useContext(ComparingChoices);
  return (
    <Paper
      component="section"
      aria-label={label}
      variant="outlined"
      sx={{
        ...reviewLayout.card,
        ...reviewLayout.slide,
        display: 'grid',
        gridTemplateRows: 'subgrid',
        gridRow: 'span ' + (rows.length + 1 + Number(!!action)),
        ...(different
          ? reviewLayout.candidate
          : removed
            ? reviewLayout.removed
            : reviewLayout.added),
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
        <ErrorBoundary
          resetKey={slide.text}
          fallback={<pre>{slide.text}</pre>}
          onCrash={onCrash}
        >
          {rows.map((row, i) => {
            if (row.hidden) return <Gap key={i} />;
            const block = row[side];
            if (row.moved && block && (different || !removed))
              return <Moved key={i} row={row} />;
            const isMarked = removed ? row.lost : row.gained;
            if (block && !isMarked && !row.text)
              return <Fragment key={i}>{block?.content}</Fragment>;
            return (
              <div
                key={i}
                className={block && isMarked ? 'changed-block' : undefined}
              >
                {block && !row.text && !row.hasMarks && (
                  <span className="change-label">
                    {different ? 'Different' : removed ? 'Removed' : 'Added'}{' '}
                  </span>
                )}
                {row.text?.[side] ?? block?.content}
              </div>
            );
          })}
        </ErrorBoundary>
      )}
      {action}
    </Paper>
  );
}

function Moved({ row: { moved, before, after } }: { row: ComparisonRow }) {
  const different = useContext(ComparingChoices);
  return (
    <div>
      <Typography variant="caption" color="text.secondary">
        {different
          ? 'At another place'
          : moved === 'up'
            ? 'Moved up'
            : 'Moved down'}
      </Typography>
      {(before ?? after)?.content}
    </div>
  );
}

function Gap() {
  return (
    <Typography
      component="div"
      variant="caption"
      color="text.secondary"
      align="center"
    >
      <span className="change-label">Unchanged content hidden</span>
      <span aria-hidden>···</span>
    </Typography>
  );
}

function Inline({ rows }: { rows: ComparisonRow[] }) {
  return (
    <Paper
      component="section"
      aria-label="Inline comparison"
      variant="outlined"
      sx={{
        ...reviewLayout.card,
        ...reviewLayout.slide,
        display: 'grid',
        gap: 2,
        gridTemplateColumns: 'minmax(0,1fr)',
      }}
    >
      {rows.map((row, index) => {
        const { text, before, after, hidden, moved, lost, gained } = row;
        if (hidden) return <Gap key={index} />;
        if (moved) return after ? <Moved key={index} row={row} /> : null;
        if (text)
          return (
            <div key={index} className="changed-block mixed">
              {text.inline}
            </div>
          );
        if (!lost && !gained)
          return <Fragment key={index}>{after?.content}</Fragment>;
        return (
          <div key={index}>
            {before && lost && (
              <Box className="changed-block" sx={reviewLayout.removed}>
                <Typography variant="caption">Removed</Typography>
                {before.content}
              </Box>
            )}
            {after && gained && (
              <Box className="changed-block" sx={reviewLayout.added}>
                <Typography variant="caption">New</Typography>
                {after.content}
              </Box>
            )}
          </div>
        );
      })}
    </Paper>
  );
}

function useBlocks(slide: SlideVersion | null, readFile: Reader) {
  const { version, path, text } = slide ?? {};
  return useMemo(
    () =>
      renderBlocks(
        text !== undefined && path !== undefined && version !== undefined
          ? { version, path, text }
          : null,
        readFile,
      ),
    [text, version, path, readFile],
  );
}

export function SlideComparison({
  left,
  right,
  inline,
  single,
  alternatives = false,
  header,
  readFile,
  afterCards,
}: SlideComparisonProps) {
  const { blocks: a, quietText: quietLeft } = useBlocks(left.slide, readFile),
    { blocks: b, quietText: quietRight } = useBlocks(right.slide, readFile);
  const leftText = left.slide?.text,
    rightText = right.slide?.text;
  const hasLeft = !!left.slide,
    hasRight = !!right.slide;
  const both = hasLeft && hasRight;
  const comparison = useMemo(
    () => compareBlocks(hasLeft ? a : b, hasRight ? b : a),
    [a, b, hasLeft, hasRight],
  );
  const [expanded, setExpanded] = useState(false);
  const rows = expanded
    ? comparison.rows.map((row) => ({ ...row, hidden: false }))
    : comparison.rows.filter(
        (row, i, all) => !row.hidden || !all[i - 1]?.hidden,
      );
  const source = useMemo(
    () => compareText(leftText ?? rightText ?? '', rightText ?? leftText ?? ''),
    [leftText, rightText],
  );
  const [isCodeShown, setIsCodeShown] = useState(false);
  const toggleCode = useCallback(() => setIsCodeShown((shown) => !shown), []);
  const diagramCode = useMemo(
    () => ({ isShown: isCodeShown, toggle: toggleCode }),
    [isCodeShown, toggleCode],
  );
  const onlySpaces =
    both &&
    leftText !== rightText &&
    quietLeft !== undefined &&
    quietLeft === quietRight;
  const key = JSON.stringify([leftText, rightText]);
  // Text in place of a drawing that failed carries no marks.
  const [crashed, setCrashed] = useState<string>();
  const onCrash = () => setCrashed(key);
  const unmarked = useMemo(
    () =>
      !!source?.lines &&
      both &&
      !onlySpaces &&
      !coversText(comparison.rows, leftText ?? '', rightText ?? ''),
    [comparison, source, both, onlySpaces, leftText, rightText],
  );
  const uncovered = unmarked || (both && crashed === key);
  const summary = [
    uncovered ? 'More changes in the slide text' : 'View slide text',
  ];
  if (!source) summary.push('detailed comparison unavailable');
  if (onlySpaces && source?.lines)
    summary.push('only spaces and blank lines differ');
  else if (source?.lines)
    summary.push(
      source.lines === 1 ? '1 line differs' : source.lines + ' lines differ',
    );
  if (source?.lineBreaks) summary.push('line breaks differ');
  // One more or fewer line end after the last line changes nothing.
  const hasOtherLineEnds =
    source?.lineBreaks &&
    [leftText, rightText].some((text) => text?.includes('\r'));
  const showText = !source || hasOtherLineEnds || uncovered;
  return (
    <DiagramCode.Provider value={diagramCode}>
      {header?.(
        uncovered && source ? source.lines : both ? comparison.count || 1 : 1,
        uncovered ? 'lines' : onlySpaces ? 'spaces' : undefined,
      )}
      {inline && both ? (
        <ErrorBoundary
          resetKey={key}
          onCrash={onCrash}
          fallback={
            <pre>
              {leftText}
              {rightText}
            </pre>
          }
        >
          <Inline rows={rows} />
        </ErrorBoundary>
      ) : (
        <ComparingChoices.Provider value={alternatives}>
          <Box sx={reviewLayout.choices}>
            {(!single || left.slide) && (
              <Side side="before" {...left} rows={rows} onCrash={onCrash} />
            )}
            {(!single || right.slide) && (
              <Side side="after" {...right} rows={rows} onCrash={onCrash} />
            )}
          </Box>
        </ComparingChoices.Provider>
      )}
      {afterCards}
      {comparison.folded && !expanded && (
        <Button
          size="small"
          sx={reviewLayout.fold}
          onClick={() => setExpanded(true)}
        >
          Show the rest of the slide
        </Button>
      )}
      {(!!leftText || !!rightText) && (
        <Box
          component="details"
          key={key}
          open={showText}
          sx={reviewLayout.source}
        >
          <summary>{summary.join(' · ')}</summary>
          <Box sx={reviewLayout.choices}>
            {leftText !== undefined && (
              <Source
                side="left"
                label={left.label}
                source={leftText}
                runs={source?.runs}
              />
            )}
            {rightText !== undefined && (
              <Source
                side="right"
                label={right.label}
                source={rightText}
                runs={source?.runs}
              />
            )}
          </Box>
        </Box>
      )}
    </DiagramCode.Provider>
  );
}
