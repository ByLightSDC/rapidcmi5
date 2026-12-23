import React, { useEffect, useRef, useState } from 'react';

import type { BaseSelection, LexicalEditor } from 'lexical';
import { $isLinkNode } from '@lexical/link';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useLexicalNodeSelection } from '@lexical/react/useLexicalNodeSelection';
import { mergeRegister } from '@lexical/utils';
import { useCellValues } from '@mdxeditor/gurx';
import classNames from 'classnames';
import {
  $createLineBreakNode,
  $getNodeByKey,
  $getSelection,
  $isNodeSelection,
  $setSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_LOW,
  DRAGSTART_COMMAND,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  SELECTION_CHANGE_COMMAND,
} from 'lexical';
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';
import type { BlockContent } from 'mdast';
import {
  disableImageResize$,
  editImageToolbarComponent$,
  imagePlaceholder$ as imagePlaceholderComponent$,
} from './index';
import styles from './styles/image-plugin.module.css';
import {
  $createDirectiveNode,
  readOnly$,
  syntaxExtensions$,
  viewMode$,
} from '@mdxeditor/editor';
import { $isImageNode, ImageNode } from './ImageNode';
import ImageResizer from './ImageResizer';
import { useLessonAssets } from '../../../../state/course/LessonAssetsContext';

import RC5LinkEditor from '../link/RC5LinkEditor';
import {
  debugLogError,
  editorInPlayback$,
  useTimeStampUUID,
  convertMarkdownToMdast,
  DEFAULT_IMAGE_LABEL_CONTENT,
  MARKER_HALF_WIDTH,
  MARKER_HALF_HEIGHT,
  isLabelDropping$,
  isTextDropping$,
  DEFAULT_IMAGE_TEXT_CONTENT,
  BROKEN_IMG_URI,
  imgCache,
  parseCssString,
  imagePreviewHandler$,
  resolveBlockMaxWidth,
} from '@rapid-cmi5/ui';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';

export interface ImageEditorProps {
  nodeKey: string;
  src: string;
  alt?: string;
  title?: string;
  width: number | 'inherit';
  height: number | 'inherit';
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  href?: string;
  id?: string; // Unique persistent ID for animation targeting
}

/**
 * LazyImage for Editor
 * @param param0
 * @returns
 */
function LazyImage({
  title,
  alt,
  className,
  imageRef,
  src,
  width,
  height,
  rest,
  style,
  id,
}: {
  title: string;
  alt: string;
  className: string | null;
  imageRef: { current: null | HTMLImageElement };
  src: string;
  width: number | 'inherit';
  height: number | 'inherit';
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  style?: React.CSSProperties;
  id?: string;
}) {
  const [url, setUrl] = useState<string>(src);

  const { getLocalFileBlobUrl } = useLessonAssets();

  // if images are local, handle that situation
  useEffect(() => {
    setUrl(src);

    if (!src.startsWith('./') && !src.startsWith('../')) {
      return;
    }

    let cancelled = false;
    let retry: ReturnType<typeof setTimeout>;
    const loadImage = async (attempt = 0) => {
      try {
        const blobUrl = await getLocalFileBlobUrl(src);
        if (cancelled) return;
        if (!blobUrl && attempt < 2) {
          retry = setTimeout(() => void loadImage(attempt + 1), 100);
        } else {
          setUrl(blobUrl ?? '');
        }
      } catch (err) {
        debugLogError(`Could not load image ${err}`);
      }
    };

    void loadImage();
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [src, getLocalFileBlobUrl]);

  // Build dimension styles that work correctly with the CSS max-width: 100% rule.
  // - width only: cap at that pixel value, height auto (natural AR preserved)
  // - both: use aspect-ratio so height scales correctly when container is narrower
  const dimStyle: React.CSSProperties = {};
  if (typeof width === 'number' && typeof height === 'number') {
    dimStyle.width = `min(${width}px, 100%)`;
    dimStyle.aspectRatio = `${width} / ${height}`;
    dimStyle.height = 'auto';
  } else if (typeof width === 'number') {
    dimStyle.width = `min(${width}px, 100%)`;
    dimStyle.height = 'auto';
  } else if (typeof height === 'number') {
    dimStyle.height = height;
    dimStyle.width = 'auto';
  }

  return (
    <img
      className={className ?? undefined}
      alt={alt}
      src={imgCache.read(url)}
      title={title}
      ref={imageRef}
      draggable="false"
      width={width}
      height={height}
      style={{ ...dimStyle, ...style }}
      id={id}
    />
  );
}
//
export function ImageEditor({
  src,
  title,
  alt,
  nodeKey,
  width,
  height,
  rest,
  href,
  id,
}: ImageEditorProps): JSX.Element | null {
  const [
    ImagePlaceholderComponent,
    disableImageResize,
    imagePreviewHandler,
    readOnly,
    EditImageToolbar,
    isPlayback,
    syntaxExtensions,
    viewMode,
  ] = useCellValues(
    imagePlaceholderComponent$,
    disableImageResize$,
    imagePreviewHandler$,
    readOnly$,
    editImageToolbarComponent$,
    editorInPlayback$,
    syntaxExtensions$,
    viewMode$,
  );
  const imageRef = React.useRef<null | HTMLImageElement>(null);
  const labelsRef = React.useRef<null | HTMLImageElement>(null);
  const urlRef = React.useRef<string | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement | null>(null);
  const [isSelected, setSelected, clearSelection] =
    useLexicalNodeSelection(nodeKey);
  const [editor] = useLexicalComposerContext();
  const [selection, setSelection] = React.useState<BaseSelection | null>(null);
  const [isHovered, setIsHovered] = React.useState(false);
  const activeEditorRef = React.useRef<LexicalEditor | null>(null);
  const [isResizing, setIsResizing] = React.useState<boolean>(false);
  const [imageSource, setImageSource] = React.useState<string | null>(null);
  const [isUrlShowing, setIsUrlShowing] = React.useState<boolean>(false);
  const anchorRef = useRef(null);
  const { generateId } = useTimeStampUUID();

  // determine styles
  // NOTE: wrapper style is required because of the way the image plugin uses
  // an inline-block style
  let styleAttribute: MdxJsxAttribute | undefined;
  let style: React.CSSProperties = {};
  const wrapperStyle: React.CSSProperties = {};
  if (rest) {
    styleAttribute = rest.find(
      (item): item is MdxJsxAttribute =>
        item.type === 'mdxJsxAttribute' && item.name === 'style',
    );

    if (styleAttribute) {
      style = parseCssString(styleAttribute.value);
      // text-align in the style string is ignored — alignment is handled via the textAlign attribute
      delete style.textAlign;
    }
  }

  // Dedicated textAlign attribute (separate from the CSS style string)
  const textAlignAttr = rest?.find(
    (item): item is MdxJsxAttribute =>
      item.type === 'mdxJsxAttribute' && item.name === 'textAlign',
  );
  const imageTextAlign = textAlignAttr?.value as
    | 'left'
    | 'center'
    | 'right'
    | undefined;
  if (imageTextAlign) {
    wrapperStyle.textAlign = imageTextAlign;
  }

  // Block-level content width override (same pattern as Tabs/Accordion/Grid)
  const contentWidthAttr = rest?.find(
    (item): item is MdxJsxAttribute =>
      item.type === 'mdxJsxAttribute' && item.name === 'contentWidth',
  );
  const contentWidth = contentWidthAttr?.value as ContentWidthEnum | undefined;
  const blockMaxWidth = resolveBlockMaxWidth(contentWidth);

  /**
   * Check click outside for Image Label feature
   * For images with links, flag to show url panel
   */
  const onClickImage = () => {
    editor.update(() => {
      let node = $getNodeByKey(nodeKey);

      if (node) {
        let linkUrl: string | undefined = undefined;
        if (node.getType() === 'image') {
          linkUrl = (node as ImageNode).getHref();
        } else {
          const parent = node.getParent();
          if ($isLinkNode(parent)) {
            linkUrl = parent.getURL();
          } else {
            //NOT link
          }
          node = parent;
        }

        if (linkUrl) {
          if (isPlayback) {
            window.open(linkUrl, '_blank', 'noreferrer');
          } else {
            urlRef.current = linkUrl;
            setIsUrlShowing(true);
          }
        }
      }
    });
  };

  useEffect(() => {
    const onDelete = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.role === 'textbox') {
        return false;
      }

      if (isSelected && $isNodeSelection($getSelection())) {
        event.preventDefault();
        const node = $getNodeByKey(nodeKey);
        if ($isImageNode(node)) {
          node.remove();
        }
      }
      return false;
    };

    const onEnter = (event: KeyboardEvent) => {
      const latestSelection = $getSelection();
      const buttonElem = buttonRef.current;
      if (
        isSelected &&
        $isNodeSelection(latestSelection) &&
        latestSelection.getNodes().length === 1
      ) {
        if (buttonElem !== null && buttonElem !== document.activeElement) {
          event.preventDefault();
          buttonElem.focus();
          return true;
        }
      }
      return false;
    };

    const onEscape = (event: KeyboardEvent) => {
      if (buttonRef.current === event.target) {
        $setSelection(null);
        editor.update(() => {
          setSelected(true);
          const parentRootElement = editor.getRootElement();
          if (parentRootElement !== null) {
            parentRootElement.focus();
          }
        });
        return true;
      }
      return false;
    };

    return mergeRegister(
      editor.registerCommand(
        KEY_DELETE_COMMAND,
        onDelete,
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        KEY_BACKSPACE_COMMAND,
        onDelete,
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(KEY_ENTER_COMMAND, onEnter, COMMAND_PRIORITY_LOW),
      editor.registerCommand(
        KEY_ESCAPE_COMMAND,
        onEscape,
        COMMAND_PRIORITY_LOW,
      ),
    );
  }, [editor, isSelected, nodeKey, setSelected]);

  const onResizeEnd = (
    nextWidth: 'inherit' | number,
    nextHeight: 'inherit' | number,
  ) => {
    // Delay hiding the resize bars for click case
    setTimeout(() => {
      setIsResizing(false);
    }, 200);

    editor.update(
      () => {
        const node = $getNodeByKey(nodeKey);
        if ($isImageNode(node)) {
          node.setWidthAndHeight(nextWidth, nextHeight);
        }
      },
      {
        onUpdate: () => {
          // clear the temporary inline styles after the update
          if (imageRef.current) {
            imageRef.current.style.width = '';
            imageRef.current.style.height = '';
          }
        },
      },
    );
  };

  const onResizeStart = () => {
    setIsResizing(true);
  };

  const draggable = $isNodeSelection(selection);
  const isFocused = isSelected;

  const passedClassName = React.useMemo(() => {
    if (rest.length === 0) {
      return null;
    }
    const className = rest.find(
      (attr) =>
        attr.type === 'mdxJsxAttribute' &&
        (attr.name === 'class' || attr.name === 'className'),
    );
    if (className) {
      return className.value as string;
    }
    return null;
  }, [rest]);

  const imageElement = (
    <LazyImage
      id={id}
      width={width}
      height={height}
      className={classNames(
        {
          [styles['focusedImage']]: isFocused,
        },
        passedClassName,
      )}
      src={imageSource ?? BROKEN_IMG_URI}
      title={title ?? ''}
      alt={alt ?? ''}
      imageRef={imageRef}
      rest={rest}
      style={style}
    />
  );

  useEffect(() => {
    if (!imagePreviewHandler) {
      setImageSource(src);
      return;
    }

    let current = true;
    let objectUrl: string | undefined;
    setImageSource(null);
    const loadPreview = async () => {
      const url = await imagePreviewHandler(src);
      // The editor creates a new object URL only for local lesson paths.
      if (src.startsWith('./') && url.startsWith('blob:')) {
        if (!current) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
      }
      if (current) setImageSource(url);
    };
    loadPreview().catch(() => {
      if (current) setImageSource(BROKEN_IMG_URI);
    });

    return () => {
      current = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, imagePreviewHandler]);

  useEffect(() => {
    let isMounted = true;
    const unregister = mergeRegister(
      editor.registerUpdateListener(({ editorState }) => {
        if (isMounted) {
          setSelection(editorState.read(() => $getSelection()));
        }
      }),
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        (_, activeEditor) => {
          activeEditorRef.current = activeEditor;
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        DRAGSTART_COMMAND,
        (event) => {
          if (event.target === imageRef.current) {
            // TODO This is just a temporary workaround for FF to behave like other browsers.
            // Ideally, this handles drag & drop too (and all browsers).
            event.preventDefault();
            return true;
          }
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
    );
    return () => {
      isMounted = false;
      unregister();
    };
  }, [editor]);

  useEffect(() => {
    const insertAnnotation = (
      name: 'imageLabel' | 'imageText',
      event: MouseEvent,
    ) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const rect = target.getBoundingClientRect();
      const x = String(event.clientX - rect.left - MARKER_HALF_WIDTH);
      const y = String(event.clientY - rect.top - MARKER_HALF_HEIGHT);
      const isLabel = name === 'imageLabel';
      editor.update(() => {
        const image = $getNodeByKey(nodeKey);
        if (!$isImageNode(image)) return;
        let imageId = image.getId();
        if (!imageId) {
          imageId = generateId();
          image.setId(imageId);
        }

        const content = convertMarkdownToMdast(
          isLabel ? DEFAULT_IMAGE_LABEL_CONTENT : DEFAULT_IMAGE_TEXT_CONTENT,
          syntaxExtensions,
        );
        const annotation = $createDirectiveNode({
          type: 'containerDirective',
          name,
          attributes: {
            ...(isLabel && { title: '**Label Title**' }),
            imageId,
            x,
            y,
          },
          children: content.children as BlockContent[],
        });
        const lineBreak = $createLineBreakNode();
        image.insertAfter(lineBreak);
        lineBreak.insertAfter(annotation);
        if (isLabel) isLabelDropping$.value = false;
        else isTextDropping$.value = false;
      });
    };

    return editor.registerCommand<MouseEvent>(
      CLICK_COMMAND,
      (event) => {
        if (isResizing) return true;
        const hitImage = event.target === imageRef.current;
        const hitLabels = labelsRef.current?.contains(event.target as Node);
        if (!hitImage && !hitLabels) return false;

        if (event.shiftKey) {
          setSelected(!isSelected);
        } else {
          clearSelection();
          setSelected(true);
        }

        if (isLabelDropping$.value && event.currentTarget) {
          insertAnnotation('imageLabel', event);
        }
        if (isTextDropping$.value && event.currentTarget) {
          insertAnnotation('imageText', event);
        }
        return true;
      },
      COMMAND_PRIORITY_LOW,
    );
  }, [
    clearSelection,
    editor,
    generateId,
    isResizing,
    isSelected,
    nodeKey,
    setSelected,
    syntaxExtensions,
  ]);

  /**
   * UE determines if this image is nested in a n <a> node
   * if so, retrieves url
   */
  useEffect(() => {
    editor.update(() => {
      if (!isSelected) {
        setIsUrlShowing(false);
      }
    });
  }, [isSelected, editor]);

  /** UE hides lnik when switching to raw mode */
  useEffect(() => {
    if (viewMode === 'source') {
      setIsUrlShowing(false);
    }
  }, [viewMode]);

  return imageSource !== null ? (
    <React.Suspense
      fallback={
        ImagePlaceholderComponent ? <ImagePlaceholderComponent /> : null
      }
    >
      <div
        style={wrapperStyle}
        onMouseOver={() => setIsHovered(true)}
        onMouseOut={() => setIsHovered(false)}
      >
        <div
          className={styles['imageWrapper']}
          data-editor-block-type="image"
          {...(contentWidth !== undefined
            ? { 'data-block-override': 'true' }
            : {})}
          {...(blockMaxWidth === null ? { 'data-block-expand': 'true' } : {})}
          {...(blockMaxWidth === null && imageTextAlign
            ? { 'data-image-align': imageTextAlign }
            : {})}
          {...(contentWidth !== undefined
            ? {
                style: {
                  '--block-max-width': blockMaxWidth ?? 'none',
                } as React.CSSProperties,
              }
            : {})}
        >
          <div
            id={`image-labels-${id}`}
            ref={labelsRef}
            style={{
              position: 'absolute',
              left: 0,
              width: '100%',
              height: '100%',
            }}
          />
          <div draggable={draggable} ref={anchorRef} onClick={onClickImage}>
            {imageElement}
          </div>
          {!isPlayback && draggable && isFocused && !disableImageResize && (
            <ImageResizer
              editor={editor}
              imageRef={imageRef}
              onResizeStart={onResizeStart}
              onResizeEnd={onResizeEnd}
            />
          )}
          {!readOnly && !isPlayback && (isFocused || isHovered) && (
            <EditImageToolbar
              nodeKey={nodeKey}
              imageSource={imageSource}
              initialImagePath={src}
              title={title ?? ''}
              alt={alt ?? ''}
              rest={rest ?? []}
              width={width === 'inherit' ? undefined : width}
              height={height === 'inherit' ? undefined : height}
              href={href}
              contentWidth={contentWidth}
              textAlign={imageTextAlign}
            />
          )}
        </div>
      </div>
      {isUrlShowing && urlRef.current && (
        <RC5LinkEditor
          isOpen={isUrlShowing}
          linkNodeKey={nodeKey}
          url={urlRef.current}
          urlIsExternal={urlRef.current.startsWith('http')}
          virtualElement={anchorRef.current}
        />
      )}
    </React.Suspense>
  ) : null;
}
