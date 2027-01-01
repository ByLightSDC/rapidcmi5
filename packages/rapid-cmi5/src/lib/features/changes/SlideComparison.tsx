import { Box, Button, Typography } from '@mui/material';
import { ChangedBlock, reviewLayout } from '@rapid-cmi5/ui';
import {
  cloneElement,
  Fragment,
  isValidElement,
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { ErrorBoundary } from '../../design-tools/rapidcmi5_mdx/editors/ErrorBoundary';
import type { TextPlace } from '../../state/dialogs/CourseBuilderTypes';
import { Named, type Change } from './changeMarks';
import { ChangesPage } from './ChangesPage';
import { ChangeSteps, stepsOf } from './ChangeSteps';
import type { ComparisonRow } from './compareBlocks';
import type { TextRun } from './compareText';
import { ShownDiagrams } from './ComparedDiagram';
import {
  useBlocks,
  useComparison,
  type Comparison,
  type ReadFile,
  type SlideVersion,
} from './useComparison';

export interface ComparisonSide {
  readonly label: string;
  readonly action?: ReactNode;
  readonly slide: SlideVersion | null;
  /** Stands in the place of a slide that this side does not have. */
  readonly missing?: string;
}

export function SlidePreview({
  verify,
  slide,
  readFile,
}: {
  slide: SlideVersion;
  verify?: string;
  readFile: ReadFile;
}) {
  const { blocks } = useBlocks(slide, readFile);
  return (
    <ErrorBoundary resetKey={slide.text} fallback={<pre>{slide.text}</pre>}>
      {blocks.map((block, i) =>
        verify &&
        (block.source.includes(verify) || block.plain?.includes(verify)) ? (
          <Box
            key={i}
            sx={{
              textDecorationLine: 'underline',
              textDecorationStyle: 'dotted',
              textDecorationColor: 'warning.main',
            }}
          >
            {block.content}
            <Typography variant="caption" color="text.secondary">
              Not confirmed. Please check this statement.
            </Typography>
          </Box>
        ) : (
          <Fragment key={i}>{block.content}</Fragment>
        ),
      )}
    </ErrorBoundary>
  );
}

function Source({
  side,
  source,
  runs,
  label,
  isChoice,
  writeOut,
}: {
  side: 'left' | 'right';
  writeOut: (text: string) => string;
  /** Whether neither version is the older one. */
  isChoice: boolean;
  source: string;
  label: string;
  runs?: readonly TextRun[];
}) {
  return (
    <Box
      sx={{
        ...reviewLayout.sourceSide,
        ...(!isChoice && reviewLayout.sourceLines[side]),
      }}
    >
      <Typography variant="caption">{label}</Typography>
      <pre aria-label={label + ' text'}>
        {!runs
          ? writeOut(source)
          : runs.map(({ lines, ...run }, index) => {
              const text = writeOut(run[side]);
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

/** The text of the slide file, below the line that says why it is worth a look. */
function SlideText({
  comparison: { source, note, key, writeOut },
  left,
  right,
  isWide,
  isChoice,
}: {
  comparison: Comparison;
  isWide: boolean;
  isChoice: boolean;
  left: ComparisonSide;
  right: ComparisonSide;
}) {
  return (
    <Box
      component="details"
      key={key}
      sx={{
        ...(note ? reviewLayout.note : reviewLayout.source),
        ...(isWide && reviewLayout.besideSides),
      }}
    >
      <summary>
        {note && <span>{note}</span>}
        <span>View slide text</span>
      </summary>
      <Box sx={reviewLayout.choices}>
        {left.slide && (
          <Source
            side="left"
            isChoice={isChoice}
            label={left.label}
            source={left.slide.text}
            runs={source?.runs}
            writeOut={writeOut}
          />
        )}
        {right.slide && (
          <Source
            side="right"
            isChoice={isChoice}
            label={right.label}
            source={right.slide.text}
            runs={source?.runs}
            writeOut={writeOut}
          />
        )}
      </Box>
    </Box>
  );
}

/** One row of a comparison on one side, or both of its versions in one text. */
function Line({
  row,
  side,
  isChoice,
}: {
  row: ComparisonRow;
  side: 'before' | 'after' | 'inline';
  isChoice: boolean;
}): ReactNode {
  if (row.hidden) return <Gap />;
  const { text, marked, moved, before, after, changes } = row;
  if (moved) {
    const block = side === 'inline' ? after : row[side];
    if (!block) return null;
    // The old place is plain, so that the block counts once.
    const [change] = changes;
    if (!change || !(isChoice || side !== 'before')) return block.content;
    const name = <Named change={change} isOld={false} />;
    const { content } = block;
    // The name follows the last word, or stands above a block without a line of words.
    return (
      <ChangedBlock kind="moved">
        {isValidElement<{ children?: ReactNode }>(content) &&
        /^(?:p|h[1-6])$/.test(String(content.type)) ? (
          cloneElement(content, {}, content.props.children, ' ', name)
        ) : (
          <>
            {name}
            {content}
          </>
        )}
      </ChangedBlock>
    );
  }
  if (text) {
    const isMarked =
      side === 'inline' || (side === 'before' ? row.lost : row.gained);
    if (isChoice || row.hasLines || !isMarked) return text[side];
    const isAdded = side === 'inline' ? row.gained : side === 'after';
    return (
      <ChangedBlock kind={isAdded ? 'added' : 'removed'}>
        {text[side]}
      </ChangedBlock>
    );
  }
  const whole = (part: 'before' | 'after') => {
    const block = row[part];
    if (!block) return null;
    const words = marked?.[part];
    if (!marked || (isChoice && words !== undefined))
      return words ?? block.content;
    const isOld = part === 'before';
    return (
      <ChangedBlock kind={isChoice ? 'different' : isOld ? 'removed' : 'added'}>
        {words === undefined && <Named change={changes[0]} isOld={isOld} />}
        {words ?? block.content}
      </ChangedBlock>
    );
  };
  if (side !== 'inline') return whole(side);
  // Without a mark both sides are drawn alike.
  if (!marked) return after?.content;
  return (
    <>
      {before && whole('before')}
      {after && whole('after')}
    </>
  );
}

function Gap() {
  return (
    <Typography
      component="div"
      variant="caption"
      color="text.secondary"
      align="center"
      data-spoken
    >
      <Box component="span" sx={reviewLayout.spoken}>
        Unchanged content hidden
      </Box>
      <span aria-hidden>···</span>
    </Typography>
  );
}

function Side({
  side,
  label,
  action,
  slide,
  missing = 'No slide in this version',
  rows,
  slideChange,
  isAlone = false,
  isChoice,
  writeOut,
  onCrash,
}: ComparisonSide & {
  side: 'before' | 'after' | 'inline';
  rows: ComparisonRow[];
  /** Given when the slide is new or removed as a whole. */
  slideChange?: Change;
  /** Whether no other side stands beside it. */
  isAlone?: boolean;
  isChoice: boolean;
  writeOut: (text: string) => string;
  onCrash: () => void;
}) {
  // Two versions of a slide share their rows, so that what is alike stands level.
  const isLevel = !isAlone && !slideChange;
  const content = slide && (
    <ErrorBoundary
      resetKey={slide.text}
      fallback={<pre>{writeOut(slide.text)}</pre>}
      onCrash={onCrash}
    >
      {rows.map((row, i) => {
        const line = <Line key={i} row={row} side={side} isChoice={isChoice} />;
        return isLevel ? <div key={i}>{line}</div> : line;
      })}
    </ErrorBoundary>
  );
  return (
    <Box
      component="section"
      aria-label={label}
      sx={{
        ...reviewLayout.slide,
        ...(isLevel && {
          display: 'grid',
          gridTemplateRows: 'subgrid',
          gridRow: 'span ' + (rows.length + 1 + Number(!!action)),
        }),
      }}
    >
      {!isAlone && (
        <Typography component="p" data-spoken sx={reviewLayout.caption}>
          {label}
        </Typography>
      )}
      {!slide ? (
        <Box sx={reviewLayout.missing}>{missing}</Box>
      ) : !slide.text.trim() ? (
        'Empty slide'
      ) : slideChange ? (
        <ChangedBlock kind={side === 'after' ? 'added' : 'removed'}>
          <Named change={slideChange} isOld={side === 'before'} />
          {content}
        </ChangedBlock>
      ) : (
        content
      )}
      {action}
    </Box>
  );
}

export interface ShownSlideProps {
  comparison: Comparison;
  left: ComparisonSide;
  right: ComparisonSide;
  inline?: boolean;
  /** Whether both sides are versions to choose from. */
  alternatives?: boolean;
  /**
   * Whether all of the slide is there from the start. The parts between the changes
   * are never left out, and no diagram waits until it scrolls into view.
   */
  isWhole?: boolean;
  afterCards?: ReactNode;
  /** The number of the change that the author is at. */
  current?: number;
  onSelect?: (number: number | undefined) => void;
  onEdit?: (place: TextPlace) => void;
  /** Changes when the project was read again, so that every picture is read again too. */
  revision?: number;
}

/** Draws a compared slide. Whoever counts the changes keeps the one that is open. */
export function ComparedSlide({
  comparison,
  left,
  right,
  inline,
  alternatives = false,
  isWhole = false,
  afterCards,
  current,
  onSelect,
  onEdit,
  revision,
}: ShownSlideProps) {
  const { both, changes, slideChange, isFolded, key, note, writeOut, onCrash } =
    comparison;
  const [expandedKey, setExpandedKey] = useState<string>();
  const isExpanded = isWhole || expandedKey === key;
  const rows = isExpanded
    ? comparison.rows.map((row) => ({ ...row, hidden: false }))
    : comparison.rows.filter(
        (row, i, all) => !row.hidden || !all[i - 1]?.hidden,
      );
  const [isCodeShown, setIsCodeShown] = useState(false);
  const toggle = useCallback(() => setIsCodeShown((shown) => !shown), []);
  const diagrams = useMemo(
    () => ({ isShown: isCodeShown, toggle, isAtOnce: isWhole }),
    [isCodeShown, toggle, isWhole],
  );

  const shared = {
    rows,
    writeOut,
    onCrash,
    isChoice: alternatives,
    slideChange,
  };
  const isWide = !(inline && (both || slideChange));
  const hasText = !!left.slide?.text || !!right.slide?.text;
  const text = hasText && (
    <SlideText
      comparison={comparison}
      left={left}
      right={right}
      isWide={isWide}
      isChoice={alternatives}
    />
  );
  const slide = isWide ? (
    <Box sx={reviewLayout.sides}>
      <Side side="before" {...shared} {...left} />
      <Side side="after" {...shared} {...right} />
    </Box>
  ) : both ? (
    <Side
      side="inline"
      isAlone
      {...shared}
      label="Inline comparison"
      slide={right.slide?.text.trim() ? right.slide : left.slide}
    />
  ) : right.slide ? (
    <Side side="after" isAlone {...shared} {...right} />
  ) : (
    <Side side="before" isAlone {...shared} {...left} />
  );
  return (
    <ChangesPage
      changes={changes}
      current={current}
      isChoice={alternatives}
      isWide={isWide}
      onSelect={onSelect}
      onEdit={onEdit}
      viewKey={[key, revision, inline].join()}
    >
      <ShownDiagrams.Provider value={diagrams}>
        {note && text}
        <Fragment key={revision}>{slide}</Fragment>
        {afterCards}
        {isFolded && !isExpanded && (
          <Button
            size="small"
            sx={{
              ...reviewLayout.fold,
              ...(isWide && reviewLayout.besideSides),
            }}
            onClick={() => setExpandedKey(key)}
          >
            Show the rest of the slide
          </Button>
        )}
        {!note && text}
      </ShownDiagrams.Provider>
    </ChangesPage>
  );
}

/** Compares two versions of a slide that the author can only look at. */
export function SlideComparison({
  steps,
  readFile,
  ...props
}: Omit<ShownSlideProps, 'comparison' | 'current' | 'onSelect' | 'onEdit'> & {
  readFile: ReadFile;
  /** The place in a header for the arrows that lead through the changes. */
  steps?: HTMLElement | null;
}) {
  const comparison = useComparison(
    props.left.slide,
    props.right.slide,
    readFile,
  );
  const [at, setAt] = useState<{ key: string; number: number }>();
  const current = at?.key === comparison.key ? at.number : undefined;
  const { length } = comparison.changes;
  return (
    <>
      {steps &&
        createPortal(
          <ChangeSteps
            {...stepsOf({
              length,
              current,
              select: (number) => setAt({ key: comparison.key, number }),
            })}
            length={length}
            current={current}
          />,
          steps,
        )}
      <ComparedSlide {...props} comparison={comparison} current={current} />
    </>
  );
}
