import type { CSSProperties } from 'react';
import {
  isPercentage,
  type ContentWidthEnum,
} from '@rapid-cmi5/cmi5-build-common';
import { resolveBlockMaxWidth } from '../../../../styles/lessonThemeStyles';

/**
 * Sizes a picture so that it never gets wider than its frame. With a width and
 * a height, the ratio of the two is kept when the frame is narrower.
 */
function getPictureStyle(
  width: number | string,
  height: number | string,
): CSSProperties {
  if (isPercentage(width)) {
    // The frame has the width of the percentage, and the picture fills it.
    return {
      width: '100%',
      height: typeof height === 'number' ? height : 'auto',
    };
  }
  if (typeof width === 'number') {
    return {
      // The styles of the page hold this inside the frame. A limit in the width
      // itself would keep a small file at its own size.
      width,
      ...(typeof height === 'number' && {
        aspectRatio: `${width} / ${height}`,
      }),
      height: 'auto',
    };
  }
  return typeof height === 'number' ? { height, width: 'auto' } : {};
}

/**
 * Places a picture the same way in the editor and in the player. The attributes
 * in `frame` work together with the picture rules of the lesson theme.
 */
export function getImageLayout(image: {
  width: number | string;
  height: number | string;
  contentWidth?: ContentWidthEnum;
  textAlign?: string;
}) {
  const { width, height, contentWidth, textAlign } = image;
  const maxWidth = resolveBlockMaxWidth(contentWidth);
  const style: CSSProperties & { '--block-max-width'?: string } = {};
  if (isPercentage(width)) {
    style.width = width;
  }
  if (contentWidth !== undefined) {
    style['--block-max-width'] = maxWidth ?? 'none';
  }
  return {
    frame: {
      'data-editor-block-type': 'image',
      ...(contentWidth !== undefined && { 'data-block-override': 'true' }),
      ...(maxWidth === null && { 'data-block-expand': 'true' }),
      ...(maxWidth === null && textAlign && { 'data-image-align': textAlign }),
      style,
    },
    picture: getPictureStyle(width, height),
  };
}
