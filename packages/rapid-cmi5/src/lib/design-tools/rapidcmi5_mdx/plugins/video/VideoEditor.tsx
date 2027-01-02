import {
  previewSources,
  useMediaPreview,
  useAutoplay,
  useStartWhenVisible,
} from '../useMediaPreview';
import React from 'react';
import {
  $getNodeByKey,
  $getSelection,
  $isNodeSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_LOW,
  DRAGSTART_COMMAND,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  NodeKey,
} from 'lexical';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useLexicalNodeSelection } from '@lexical/react/useLexicalNodeSelection';
import { mergeRegister } from '@lexical/utils';
import {
  videoPlaceholder$,
  disableVideoResize$,
  videoPreviewHandler$,
  editVideoToolbarComponent$,
  disableVideoSettingsButton$,
} from './index';
import { $isVideoNode } from './VideoNode';
import { isSlideAddress, isPercentage } from '@rapid-cmi5/cmi5-build-common';
import styles from './styles/video-plugin.module.css';
import { useCellValues } from '@mdxeditor/gurx';
import VideoResizer from './VideoResizer';
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';

interface VideoComponentProps {
  autoPlay: boolean;
  src?: string;
  poster?: string;
  title?: string;
  nodeKey: NodeKey;
  width: number | string;
  height: number | string;
  resizable: boolean;
  videoId: string;
  captionSrc?: string;
}

function VideoComponent({
  autoPlay,
  src,
  poster,
  title,
  nodeKey,
  width,
  height,
  resizable,
  videoId,
  captionSrc,
}: VideoComponentProps): JSX.Element {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  useStartWhenVisible(videoRef, autoPlay);
  const [isSelected, setSelected, clearSelection] =
    useLexicalNodeSelection(nodeKey);
  const [isResizing, setIsResizing] = React.useState(false);
  const [editor] = useLexicalComposerContext();

  const onResizeStart = () => {
    setIsResizing(true);
  };

  const onResizeEnd = React.useCallback(
    (nextWidth: 'inherit' | number, nextHeight: 'inherit' | number) => {
      setTimeout(() => {
        setIsResizing(false);
      }, 200);

      editor.update(() => {
        const node = $getNodeByKey(nodeKey);
        if ($isVideoNode(node)) {
          node.setWidthAndHeight(nextWidth, nextHeight);
        }
      });
    },
    [editor, nodeKey],
  );

  React.useEffect(() => {
    const onDelete = (event: KeyboardEvent) => {
      if (isSelected && $isNodeSelection($getSelection())) {
        event.preventDefault();
        const node = $getNodeByKey(nodeKey);
        if ($isVideoNode(node)) {
          node.remove();
          return true;
        }
      }
      return false;
    };

    const onEnter = (event: KeyboardEvent) => {
      const latestSelection = $getSelection();
      if (
        isSelected &&
        $isNodeSelection(latestSelection) &&
        latestSelection.getNodes().length === 1
      ) {
        const node = $getNodeByKey(nodeKey);
        if ($isVideoNode(node)) {
          event.preventDefault();
          // Handle enter key if needed
          return true;
        }
      }
      return false;
    };

    const onEscape = () => {
      if (isSelected) {
        const node = $getNodeByKey(nodeKey);
        if ($isVideoNode(node)) {
          clearSelection();
          setSelected(false);
          return true;
        }
      }
      return false;
    };

    const onClick = (event: MouseEvent) => {
      if (isResizing) {
        return true;
      }
      if (event.target === videoRef.current) {
        if (event.shiftKey) {
          setSelected(!isSelected);
        } else {
          clearSelection();
          setSelected(true);
        }
        return true;
      }
      return false;
    };

    return mergeRegister(
      editor.registerCommand<MouseEvent>(
        CLICK_COMMAND,
        onClick,
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        DRAGSTART_COMMAND,
        (event) => {
          if (event.target === videoRef.current) {
            event.preventDefault();
            return true;
          }
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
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
  }, [clearSelection, editor, isResizing, isSelected, nodeKey, setSelected]);

  const isFocused = isSelected;

  return (
    <React.Suspense fallback={null}>
      <div
        style={{
          position: 'relative',
          display: 'inline-block',
          width: isPercentage(width) ? '100%' : undefined,
        }}
      >
        <video
          className={
            isFocused
              ? `${styles.focusedVideo} ${styles.videoNode}`
              : styles.videoNode
          }
          src={src}
          poster={poster}
          title={title}
          ref={videoRef}
          style={{
            height: typeof height === 'number' ? `${height}px` : height,
            maxWidth: '100%',
            // The frame around the video has the width of a percentage.
            width: isPercentage(width)
              ? '100%'
              : typeof width === 'number'
                ? `${width}px`
                : width,
          }}
          controls
          muted={autoPlay}
          draggable={false}
          data-video-id={videoId}
          data-caption-src={captionSrc}
        >
          {captionSrc && (
            <track
              kind="captions"
              src={captionSrc}
              srcLang="en"
              label="English"
              default
            />
          )}
        </video>
        {resizable && isFocused && (
          <VideoResizer
            editor={editor}
            videoRef={videoRef}
            onResizeStart={onResizeStart}
            onResizeEnd={onResizeEnd}
          />
        )}
      </div>
    </React.Suspense>
  );
}

export interface VideoEditorProps {
  src: string;
  title?: string;
  nodeKey: NodeKey;
  width: number | string;
  height: number | string;
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  videoId: string;
  autoplay: boolean;
  captionSrc?: string;
}

export function VideoEditor({
  src: source,
  title,
  nodeKey,
  width,
  height,
  rest,
  videoId,
  autoplay,
  captionSrc: caption,
}: VideoEditorProps): JSX.Element {
  const sources = previewSources(source, caption);
  const [Placeholder] = useCellValues(videoPlaceholder$);
  const [disableResize] = useCellValues(disableVideoResize$);
  const [EditVideoToolbar] = useCellValues(editVideoToolbarComponent$);
  const [disableSettingsButton] = useCellValues(disableVideoSettingsButton$);
  const [handler] = useCellValues(videoPreviewHandler$);
  const autoPlay = useAutoplay(autoplay, handler);
  const previewSrc = useMediaPreview(sources?.src, handler);
  const previewCaptionSrc = useMediaPreview(sources?.captionSrc, handler);
  const poster = rest.find(
    (attribute): attribute is MdxJsxAttribute =>
      attribute.type === 'mdxJsxAttribute' && attribute.name === 'poster',
  )?.value;
  const previewPoster = useMediaPreview(
    sources && typeof poster === 'string' && isSlideAddress(poster, 'media')
      ? poster
      : undefined,
    handler,
  );
  const [isSelected] = useLexicalNodeSelection(nodeKey);

  if (!sources) return <span>Use Edit Markdown to repair this video.</span>;
  const initialVideoPath = sources.src.startsWith('./') ? sources.src : null;

  return (
    <React.Suspense fallback={Placeholder ? <Placeholder /> : null}>
      <div
        style={{
          position: 'relative',
          display: 'inline-block',
          width: isPercentage(width) ? width : undefined,
        }}
      >
        <VideoComponent
          autoPlay={autoPlay}
          src={previewSrc ?? undefined}
          poster={previewPoster ?? undefined}
          title={title}
          nodeKey={nodeKey}
          width={width}
          height={height}
          resizable={!disableResize}
          videoId={videoId}
          captionSrc={previewCaptionSrc ?? undefined}
        />
        {previewSrc === null && (
          <span role="status">Video not found. Check the file.</span>
        )}
        {previewCaptionSrc === null && (
          <span role="status">Captions not found. Check the file.</span>
        )}
        {previewPoster === null && (
          <span role="status">Poster not found. Check the file.</span>
        )}
        {isSelected && !disableSettingsButton && EditVideoToolbar && (
          <EditVideoToolbar
            nodeKey={nodeKey}
            videoSource={source}
            initialVideoPath={initialVideoPath}
            title={title || ''}
            rest={rest}
            width={width === 'inherit' ? undefined : width}
            height={height === 'inherit' ? undefined : height}
            autoplay={autoplay}
            captionSrc={caption}
          />
        )}
      </div>
    </React.Suspense>
  );
}
