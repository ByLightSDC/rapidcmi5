import { learnerLayout } from './theme/learner';
import { blockLayout } from './theme/blocks';
import {
  BlockPaddingEnum,
  ContentWidthEnum,
  DefaultAlignmentEnum,
  Rc5Theme,
} from '@rapid-cmi5/cmi5-build-common';

export const CONTENT_WIDTH_MAP: Record<ContentWidthEnum, string | null> = {
  [ContentWidthEnum.None]: null,
  [ContentWidthEnum.Small]: '55%',
  [ContentWidthEnum.Medium]: '75%',
  [ContentWidthEnum.Large]: '100%',
};

export const BLOCK_PADDING_MAP: Record<string, string | null> = {
  [BlockPaddingEnum.None]: null,
  [BlockPaddingEnum.Small]: blockLayout.padding.small,
  [BlockPaddingEnum.Medium]: blockLayout.padding.medium,
  [BlockPaddingEnum.Large]: blockLayout.padding.large,
};

export const ALIGNMENT_MAP: Record<
  DefaultAlignmentEnum,
  { textAlign: string; justifyContent: string }
> = {
  [DefaultAlignmentEnum.Left]: {
    textAlign: 'start',
    justifyContent: 'flex-start',
  },
  [DefaultAlignmentEnum.Center]: {
    textAlign: 'center',
    justifyContent: 'center',
  },
  [DefaultAlignmentEnum.Right]: {
    textAlign: 'end',
    justifyContent: 'flex-end',
  },
};

export const DEFAULT_LESSON_THEME = {
  contentWidth: ContentWidthEnum.None,
  blockPadding: BlockPaddingEnum.None,
  defaultAlignment: DefaultAlignmentEnum.Left,
  defaultActivityAlignment: DefaultAlignmentEnum.Center,
};

/**
 * Resolves the explicit block-level maxWidth CSS value.
 * Returns the CSS string only when a block-level override is set.
 * Returns undefined when no override — callers can then fall back to lesson theme.
 * Returns null when override is ContentWidthEnum.None (unconstrained / no max-width).
 */
export function resolveBlockMaxWidth(
  blockContentWidth: ContentWidthEnum | undefined,
): string | null | undefined {
  if (blockContentWidth === undefined) return undefined;
  return CONTENT_WIDTH_MAP[blockContentWidth] ?? null;
}

/**
 * Resolves a Theme to concrete CSS values.
 * Returns null if no theme is set (avoids unnecessary style injection).
 */
export function resolveLessonThemeCSS(theme?: Rc5Theme): {
  maxWidth: string | null;
  blockPadding: string | null;
  textAlign: string;
  justifyContent: string;
} | null {
  if (!theme) return null;

  const width = theme.contentWidth || DEFAULT_LESSON_THEME.contentWidth;
  const padding = theme.blockPadding || DEFAULT_LESSON_THEME.blockPadding;
  const alignment =
    theme.defaultAlignment || DEFAULT_LESSON_THEME.defaultAlignment;

  const resolvedPadding =
    padding === BlockPaddingEnum.Custom
      ? `${theme.blockPaddingCustomValue ?? 16}px`
      : (BLOCK_PADDING_MAP[padding] ?? null);

  return {
    maxWidth: CONTENT_WIDTH_MAP[width] ?? null,
    blockPadding: resolvedPadding,
    ...ALIGNMENT_MAP[alignment],
  };
}

/**
 * Generates a scoped CSS string that applies lesson theme defaults
 * to the MDX editor content area.
 *
 * - Content width: sets max-width and centers the content area
 * - Block padding: adds vertical spacing between top-level block elements
 * - Alignment: sets text-align on top-level block elements
 *
 * Uses direct child combinator (>) so per-component alignment overrides
 * (Grid, Accordion, Tabs) naturally take precedence.
 */
export function generateLessonThemeStyleTag(
  scopedClass: string,
  theme?: Rc5Theme,
  slideWidth?: number,
  isPlayback?: boolean,
): string {
  const css = resolveLessonThemeCSS(theme);

  // Always-emitted rules — must fire regardless of lesson theme settings.
  // Image block overrides must work even when no lesson content width is set.
  // NOTE: scoped to image-typed decorators only; inline `:anim[...]{}` and other
  // textDirectives also render as `<p> > [data-lexical-decorator]` and must keep
  // flowing inline with surrounding text.
  const imageBaseRule = `
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > p > [data-lexical-decorator]:has([data-editor-block-type="image"]) {
      display: block;
      width: 100%;
    }
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > p > [data-lexical-decorator]:has([data-editor-block-type="image"]) > div {
      width: 100%;
    }
    .${scopedClass} .mdxeditor-root-contenteditable [data-editor-block-type="image"] {
      max-width: 100%;
    }
    .${scopedClass} .mdxeditor-root-contenteditable [data-editor-block-type="image"][data-block-override] {
      max-width: var(--block-max-width) !important;
    }
    .${scopedClass} .mdxeditor-root-contenteditable [data-editor-block-type="image"] img {
      max-width: 100%;
      height: auto;
    }
    ${
      isPlayback
        ? `.${scopedClass} .mdxeditor-root-contenteditable video {
      display: block;
      width: 100%;
      height: auto;
    }
    .${scopedClass} .mdxeditor-root-contenteditable audio {
      display: block;
      width: 100%;
    }`
        : ''
    }
    .${scopedClass} .mdxeditor-root-contenteditable [data-editor-block-type="image"][data-block-expand] img {
      display: block;
    }
    .${scopedClass} .mdxeditor-root-contenteditable [data-editor-block-type="image"][data-image-align="center"] img {
      margin-left: auto;
      margin-right: auto;
    }
    .${scopedClass} .mdxeditor-root-contenteditable [data-editor-block-type="image"][data-image-align="right"] img {
      margin-left: auto;
      margin-right: 0;
    }
  `;

  // Always emit --content-margin so directive calc() expressions resolve even when no theme is set.
  if (!css)
    return (
      `.${scopedClass} { --content-margin: ${blockLayout.padding.none}; }` +
      imageBaseRule
    );

  const widthRule = css.maxWidth
    ? `
  .${scopedClass} {
    --lesson-content-width: ${css.maxWidth};
    --content-margin: calc((100% - var(--lesson-content-width)) / 2);
  }
  @media ${learnerLayout.phoneWindow} {
    .${scopedClass} {
      --lesson-content-width: 100%;
    }
  }
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > a:has(img) {
    display: block;
  }
  .${scopedClass} .mdxeditor-root-contenteditable {
    overflow: visible;
  }
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > [data-lexical-decorator],
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > table,
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > a:has(img),
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > video,
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > audio,
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > p > audio {
    max-width: var(--lesson-content-width);
    margin-left: auto;
    margin-right: auto;
  }
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > [data-lexical-decorator]:has([data-block-override]) {
    max-width: var(--block-max-width) !important;
    margin-left: auto;
    margin-right: auto;
  }
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > p:has([data-block-override]) {
    max-width: var(--block-max-width) !important;
    margin-left: auto;
    margin-right: auto;
  }
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > p > [data-lexical-decorator]:has([data-block-override]) {
    max-width: var(--block-max-width) !important;
    margin-left: auto;
    margin-right: auto;
  }
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > [data-lexical-decorator] [data-lexical-editor="true"] [data-lexical-decorator] {
    max-width: none;
    margin-left: unset;
    margin-right: unset;
  }
  .${scopedClass} .mdxeditor-root-contenteditable > div > div > [data-lexical-decorator] [data-lexical-editor="true"] {
      --content-margin: ${blockLayout.padding.none};
  }`
    : `
  .${scopedClass} {
      --content-margin: ${blockLayout.padding.none};
  }`;

  const paragraphWidthRule = css.maxWidth
    ? `
    .${scopedClass} .lesson-byline,
    .${scopedClass} .slide-title,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > p:not(:has([data-block-expand])),
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > [data-lexical-paragraph="true"],
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > ul,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > ol,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > blockquote,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h1,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h2,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h3,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h4,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h5,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h6 {
      max-width: var(--lesson-content-width);
      margin-left: auto;
      margin-right: auto;
    }`
    : '';

  const alignmentRule = css.textAlign
    ? `
    .${scopedClass} .lesson-byline,
    .${scopedClass} .slide-title,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > p,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > [data-lexical-paragraph="true"],
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > ul,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > ol,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > blockquote,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h1,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h2,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h3,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h4,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h5,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > h6 {
      text-align: ${css.textAlign};
    }`
    : '';

  const blockBaseRule = `
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > [data-lexical-decorator] + p:empty,
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > p:empty:has(+ [data-lexical-decorator]) {
      margin-top: 0;
      margin-bottom: 0;
    }
`;

  const blockPaddingRule = css.blockPadding
    ? `
    .${scopedClass} {
      --block-padding: ${css.blockPadding};
    }
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > [data-lexical-decorator]:not(:first-child),
    .${scopedClass} .mdxeditor-root-contenteditable > div > div > p:not(:first-child) {
      margin-top: ${css.blockPadding};
    }`
    : '';

  return (
    imageBaseRule +
    paragraphWidthRule +
    alignmentRule +
    widthRule +
    blockPaddingRule +
    blockBaseRule
  );
}

/** A lesson without a theme uses medium padding. A theme may explicitly remove it. */
export function resolveBlockPadding(
  css: ReturnType<typeof resolveLessonThemeCSS>,
) {
  return css
    ? (css.blockPadding ?? blockLayout.padding.none)
    : blockLayout.padding.medium;
}
