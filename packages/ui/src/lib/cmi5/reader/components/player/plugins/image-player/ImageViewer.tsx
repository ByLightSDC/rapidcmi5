import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import React, { useEffect, useState } from 'react';
import { useCellValues } from '@mdxeditor/gurx';
import classNames from 'classnames';
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';

import { imagePlaceholder$ as imagePlaceholderComponent$ } from './index';
import type { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { ToolbarButton } from '../../../../../../inputs/buttons/ToolButton';
import { getImageLayout } from '../../../../../mdx/plugins/image/imageLayout';
import { imagePreviewHandler$ } from '../../../../../mdx/plugins/image/methods';
import {
  imgCache,
  parseCssString,
} from '../../../../../mdx/plugins/image/constants';

import Tooltip from '@mui/material/Tooltip';
import { Maximize2 } from 'lucide-react';
import Box from '@mui/material/Box';
export interface ImageViewerProps {
  nodeKey: string;
  src: string;
  alt?: string;
  title?: string;
  width: number | string;
  height: number | string;
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  href?: string;
  id?: string; // Unique persistent ID for animation targeting
}

function LazyImage({
  title,
  alt,
  className,
  src,
  width,
  height,
  rest,
  style,
  id,
  isLinked,
  onFullscreenHintVisibilityChange,
  onScaleChange,
  onMissingWidth,
}: {
  title: string;
  alt: string;
  className: string | null;
  src: string;
  width: number | string;
  height: number | string;
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  style?: React.CSSProperties;
  id?: string;
  isLinked: boolean;
  onScaleChange: (smaller: boolean) => void;
  onMissingWidth: (fill: boolean) => void;
  onFullscreenHintVisibilityChange: (visible: boolean) => void;
}) {
  const [url] = useState<string>(src);
  const picture = React.useRef<HTMLImageElement>(null);
  const cached = imgCache.readImage(url);

  useEffect(() => {
    const image = picture.current;
    if (!image) return;
    const standalone =
      !isLinked &&
      !image.closest('td, th') &&
      !image.closest('p')?.textContent?.trim();
    const measure = () => {
      // An SVG with only a viewBox can collapse inside a frame sized to its contents.
      if (
        !style?.width &&
        !style?.height &&
        image.naturalWidth &&
        image.clientWidth === 0 &&
        image.getClientRects().length
      ) {
        onMissingWidth(true);
      }
      onScaleChange(
        standalone &&
          image.clientWidth > 0 &&
          image.clientWidth < cached.naturalWidth,
      );
    };
    measure();
    image.addEventListener('load', measure);
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(image);
    // An image without a width stays at zero when its tab opens, but its frame grows.
    const frame = image.closest('#image-styles');
    if (frame) observer?.observe(frame);
    return () => {
      image.removeEventListener('load', measure);
      observer?.disconnect();
    };
  }, [
    isLinked,
    onScaleChange,
    onMissingWidth,
    style?.width,
    style?.height,
    cached,
  ]);

  return (
    <img
      ref={picture}
      id={id}
      className={className ?? undefined}
      alt={alt}
      aria-label={isLinked ? undefined : `${alt} Click to view full screen.`}
      src={cached.src}
      title={title}
      draggable="false"
      width={width}
      height={height}
      style={style}
      // linked images already navigate via the surrounding <a> on click/enter,
      // so only non-linked images get the full-screen keyboard trigger + warning
      tabIndex={isLinked ? undefined : 0}
      onKeyDown={
        isLinked
          ? undefined
          : (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.currentTarget.parentElement
                  ?.querySelector<HTMLElement>('[data-image-labels]')
                  ?.click();
              }
            }
      }
      // keyboard focus lands on the image itself (it sits under the overlay),
      // so the overlay's tooltip is shown/hidden in sync with focus here too
      onFocus={
        isLinked ? undefined : () => onFullscreenHintVisibilityChange(true)
      }
      onBlur={
        isLinked ? undefined : () => onFullscreenHintVisibilityChange(false)
      }
    />
  );
}

const annotationLayer: React.CSSProperties = { position: 'absolute', inset: 0 };

export function ImageViewer({
  src,
  title,
  alt,
  nodeKey,
  width,
  height,
  rest,
  href,
  id,
}: ImageViewerProps): JSX.Element | null {
  const [ImagePlaceholderComponent, imagePreviewHandler] = useCellValues(
    imagePlaceholderComponent$,
    imagePreviewHandler$,
  );
  const [imageSource, setImageSource] = React.useState<string | null>(null);
  const [scaledDown, setScaledDown] = useState(false);
  const [fillColumn, setFillColumn] = useState(false);
  // Linked images already navigate/announce via the <a>, so no fullscreen
  // treatment needed. Uses a callback ref (not a mount effect) since this
  // div isn't rendered until imageSource resolves, which an effect could miss.
  const [isLinked, setIsLinked] = React.useState(false);
  const labels = React.useRef<HTMLDivElement | null>(null);
  const labelsRef = React.useCallback((node: HTMLDivElement | null) => {
    labels.current = node;
    if (node) {
      setIsLinked(node.closest('a') != null);
    }
  }, []);
  // the tooltip's child (the overlay) only ever gets mouse hover, since
  // keyboard focus lands on the <img> underneath it - control the tooltip's
  // open state directly so both trigger it
  const [showFullscreenHint, setShowFullscreenHint] = React.useState(false);

  // the overlay sits on top of the <img>, so its native title-attribute
  // tooltip can never be reached by hover - fold it into this tooltip
  // instead, since that's the one that actually receives hover/focus
  const fullscreenTooltipText = title
    ? `${title} — Click to view full screen`
    : 'Click to view full screen';

  // determine styles
  let styleAttribute: MdxJsxAttribute | undefined;
  let style: React.CSSProperties = {};
  const wrapperStyle: React.CSSProperties = {};
  if (rest) {
    styleAttribute = rest.find(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (item: any): item is MdxJsxAttribute =>
        item.type === 'mdxJsxAttribute' && item.name === 'style',
    );

    if (styleAttribute) {
      style = parseCssString(styleAttribute.value);

      // the textAlign property is removed here and instead used on a wrapper div
      if (style.textAlign) {
        wrapperStyle.textAlign = style.textAlign;
        delete style.textAlign;
      }
    }
  }

  const readAttribute = (name: string) => {
    const attribute = rest.find(
      (item): item is MdxJsxAttribute =>
        item.type === 'mdxJsxAttribute' && item.name === name,
    );
    return typeof attribute?.value === 'string' ? attribute.value : undefined;
  };
  const textAlign = readAttribute('data-text-align');
  if (textAlign) {
    wrapperStyle.textAlign = textAlign as React.CSSProperties['textAlign'];
  }
  const layout = getImageLayout({
    width,
    height,
    contentWidth: readAttribute('data-content-width') as
      | ContentWidthEnum
      | undefined,
    textAlign,
  });

  useEffect(() => {
    if (!isSlideAddress(src, 'media')) {
      setImageSource(null);
      return;
    }
    if (imagePreviewHandler) {
      const callPreviewHandler = async () => {
        const updatedSrc = await imagePreviewHandler(src);
        setImageSource(updatedSrc);
      };
      callPreviewHandler().catch((e: unknown) => {
        console.error(e);
      });
    } else {
      setImageSource(src);
    }
  }, [src, imagePreviewHandler]);

  const passedClassName = React.useMemo(() => {
    if (rest.length === 0) {
      return null;
    }
    const className = rest.find(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (attr: any) =>
        attr.type === 'mdxJsxAttribute' &&
        (attr.name === 'class' || attr.name === 'className'),
    );
    if (className) {
      return className.value as string;
    }
    return null;
  }, [rest]);

  return imageSource !== null ? (
    <React.Suspense
      fallback={
        ImagePlaceholderComponent ? <ImagePlaceholderComponent /> : null
      }
    >
      <div id="image-styles" style={wrapperStyle}>
        <div
          id="image-wrapper"
          {...layout.frame}
          style={{
            ...layout.frame.style,
            ...(fillColumn && { width: '100%' }),
          }}
        >
          <LazyImage
            id={id}
            width={width}
            height={height}
            className={classNames(passedClassName)}
            src={imageSource}
            title={title ?? ''}
            alt={alt || title || ''}
            isLinked={isLinked}
            onScaleChange={setScaledDown}
            onMissingWidth={setFillColumn}
            onFullscreenHintVisibilityChange={setShowFullscreenHint}
            rest={rest}
            style={{
              ...layout.picture,
              ...(fillColumn && { width: '100%' }),
              ...style,
            }}
          />
          {isLinked ? (
            <div
              id={`image-labels-${id}`}
              ref={labelsRef}
              data-image-labels=""
              style={annotationLayer}
            />
          ) : (
            <Tooltip title={fullscreenTooltipText} open={showFullscreenHint}>
              <div
                id={`image-labels-${id}`}
                ref={labelsRef}
                data-image-labels=""
                role="presentation"
                // Overrides Tooltip's auto-injected aria-label (MUI always clones
                // title onto it), which duplicated the image's name as an unlabeled grouping.
                aria-label={undefined}
                onMouseEnter={() => setShowFullscreenHint(true)}
                onMouseLeave={() => setShowFullscreenHint(false)}
                style={annotationLayer}
              />
            </Tooltip>
          )}
        </div>
        {!isLinked && scaledDown && (
          <Box sx={{ display: 'flex', justifyContent: 'flex-start' }}>
            <ToolbarButton
              label="Enlarge image"
              Icon={Maximize2}
              onClick={() => labels.current?.click()}
            />
          </Box>
        )}
      </div>
    </React.Suspense>
  ) : null;
}
