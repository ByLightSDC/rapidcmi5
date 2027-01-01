import { withLineFeeds } from '@rapid-cmi5/ui';
import { Children, useCallback, useMemo, useState } from 'react';
import renderMarkdown from 'react-markdown';
import rehypeRaw from 'rehype-raw';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { compareBlocks, coversText, type Block } from './compareBlocks';
import { compareText } from './compareText';
import { sharedHidden, writeCodes } from './hiddenCodes';
import { describeHidden, nothingHidden, type Hidden } from './hiddenChange';
import { slideMarkdown } from './slideMarkdown';

export interface SlideVersion {
  readonly version: string;
  readonly path: string;
  readonly text: string;
}

/**
 * Returns the picture bytes of one version, or null when it has no such file.
 * Pass the same function on every render. A new function reads every picture again.
 */
export type ReadFile = (
  version: string,
  path: string,
) => Promise<Uint8Array | null>;

interface DrawnSlide {
  blocks: Block[];
  /** The text without spaces and blank lines that change nothing on the slide. */
  quietText?: string;
  hidden?: Hidden;
}

/** Parse the complete slide so references and directives keep their context on either side. */
function renderBlocks(
  slide: SlideVersion | null,
  readFile: ReadFile,
  writeOut?: (text: string) => string,
): DrawnSlide {
  if (!slide || !slide.text.trim()) return { blocks: [] };
  const {
    directives,
    passiveOnly,
    components,
    sources,
    cards,
    hidden,
    getQuietText,
  } = slideMarkdown(slide, readFile, writeOut);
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
      const { source = slide.text, plain, start, end } = sources[i] ?? {};
      return {
        content: cards.get(i) ?? content,
        quiz: cards.has(i),
        source,
        plain,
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
      // A slide that is shown as its text hides nothing.
      hidden:
        quietBody === undefined
          ? undefined
          : {
              parts: hidden.map((part) => ({
                ...part,
                at: part.at === undefined ? undefined : part.at + skipped,
              })),
              settings: slide.text.slice(0, skipped),
            },
    };
  } catch {
    return {
      blocks: [
        {
          content: <pre>{writeOut?.(slide.text) ?? slide.text}</pre>,
          source: slide.text,
        },
      ],
    };
  }
}

/**
 * Draws the blocks of a slide.
 * @param writeOut Writes out the characters that nobody sees. Pass the same function
 * on every render.
 */
export function useBlocks(
  slide: SlideVersion | null,
  readFile: ReadFile,
  writeOut?: (text: string) => string,
) {
  const { version, path, text } = slide ?? {};
  return useMemo(
    () =>
      renderBlocks(
        text !== undefined && path !== undefined && version !== undefined
          ? { version, path, text }
          : null,
        readFile,
        writeOut,
      ),
    [text, version, path, readFile, writeOut],
  );
}

/**
 * Compares two versions of a slide.
 * @param isSingle Whether a slide that has one version is new or removed as a
 * whole, instead of a version that is missing beside the other one.
 */
export function useComparison(
  left: SlideVersion | null,
  right: SlideVersion | null,
  readFile: ReadFile,
  isSingle = false,
) {
  const leftText = left?.text,
    rightText = right?.text;
  const shared = useMemo(
    () => sharedHidden(leftText, rightText),
    [leftText, rightText],
  );
  const writeOut = useCallback(
    (text: string) => writeCodes(text, shared),
    [shared],
  );
  const a = useBlocks(left, readFile, writeOut),
    b = useBlocks(right, readFile, writeOut);
  const hasLeft = !!left,
    hasRight = !!right;
  const both = hasLeft && hasRight;
  const comparison = useMemo(
    () =>
      compareBlocks(
        hasLeft ? a.blocks : b.blocks,
        hasRight ? b.blocks : a.blocks,
      ),
    [a, b, hasLeft, hasRight],
  );
  const source = useMemo(
    () => compareText(leftText ?? rightText ?? '', rightText ?? leftText ?? ''),
    [leftText, rightText],
  );
  const key = JSON.stringify([leftText, rightText]);
  const slideChange = useMemo(
    () =>
      isSingle && hasLeft !== hasRight
        ? { left: leftText ?? '', right: rightText ?? '', part: 'slide' }
        : undefined,
    [isSingle, hasLeft, hasRight, leftText, rightText],
  );
  // Text in place of a drawing that failed carries no marks.
  const [crashed, setCrashed] = useState<string>();
  const hasCrashed = crashed === key;
  const changes = useMemo(
    () => (hasCrashed ? [] : slideChange ? [slideChange] : comparison.changes),
    [comparison, hasCrashed, slideChange],
  );

  const note = useMemo(() => {
    if (slideChange && !hasCrashed) {
      const rows = comparison.rows.map(({ before, after }) => ({
        before: hasLeft ? before : undefined,
        after: hasRight ? after : undefined,
        changed: true,
      }));
      return describeHidden(
        hasLeft ? a.hidden : nothingHidden,
        hasRight ? b.hidden : nothingHidden,
        rows,
        { hasOthers: false, hasMarks: true },
      );
    }
    if (!both || leftText === rightText) return undefined;
    if (hasCrashed)
      return "This slide can't be drawn here. Its text shows what changed.";
    // One more or fewer line end after the last line changes nothing.
    const lineBreaks =
      source?.lineBreaks &&
      [leftText, rightText].some((text) => text?.includes('\r'))
        ? 'The kind of line breaks changed.'
        : undefined;
    if (source && !source.lines) return lineBreaks;
    if (a.quietText !== undefined && a.quietText === b.quietText)
      return 'Only spaces and blank lines differ.';
    const hasMarks = comparison.changes.length > 0;
    const [before = '', after = ''] = [leftText, rightText];
    if (!hasMarks && before.replace(/\s/g, '') === after.replace(/\s/g, ''))
      return 'Only spaces and blank lines differ.';
    const hasOthers = !coversText(comparison.rows, before, after);
    const hidden = describeHidden(a.hidden, b.hidden, comparison.rows, {
      hasOthers,
      hasMarks,
    });
    return [hidden, lineBreaks].filter(Boolean).join(' ') || undefined;
  }, [
    a,
    b,
    both,
    comparison,
    hasCrashed,
    hasLeft,
    hasRight,
    leftText,
    rightText,
    slideChange,
    source,
  ]);

  return {
    key,
    both,
    rows: comparison.rows,
    isFolded: comparison.folded,
    changes,
    /** Given when the slide is new or removed as a whole. */
    slideChange,
    source,
    /** Writes out the characters that nobody sees, if they are not in both texts. */
    writeOut,
    /** What differs and cannot be seen on the slide, in one line. */
    note,
    onCrash: () => setCrashed(key),
  };
}

export type Comparison = ReturnType<typeof useComparison>;
