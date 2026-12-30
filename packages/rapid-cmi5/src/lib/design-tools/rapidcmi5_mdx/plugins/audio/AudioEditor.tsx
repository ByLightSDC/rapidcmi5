import { blockEditor } from '@rapid-cmi5/ui';
import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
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
  SELECTION_CHANGE_COMMAND,
} from 'lexical';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useLexicalNodeSelection } from '@lexical/react/useLexicalNodeSelection';
import { mergeRegister } from '@lexical/utils';
import {
  audioFilePath$,
  audioPlaceholder$,
  audioPreviewHandler$,
  editAudioToolbarComponent$,
  disableAudioSettingsButton$,
} from './index';
import { $isAudioNode } from './AudioNode';
import styles from './styles/audio-plugin.module.css';
import { AudioTranscript } from './AudioTranscript';
import { useCellValues } from '@mdxeditor/gurx';
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';

interface AudioComponentProps {
  src: string;
  title?: string;
  nodeKey: NodeKey;
  id: string;
  /** Original caption path, serialized onto the element for the player/LRS. */
  captionSrc?: string;
  /** Fetchable caption URL (blob in the builder, relative path in the player). */
  resolvedCaptionSrc?: string;
  /** Back-compat: legacy inline transcript text, rendered read-only. */
  captionText?: string;
}

function AudioComponent({
  src,
  title,
  nodeKey,
  id,
  captionSrc,
  resolvedCaptionSrc,
  captionText,
}: AudioComponentProps): JSX.Element {
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const [isSelected, setSelected, clearSelection] =
    useLexicalNodeSelection(nodeKey);
  const [editor] = useLexicalComposerContext();

  const containerRef = React.useRef<HTMLDivElement | null>(null);

  const selectAudio = (shiftKey: boolean) => {
    if (shiftKey) {
      setSelected(!isSelected);
    } else {
      clearSelection();
      setSelected(true);
    }
  };

  React.useEffect(() => {
    const onDelete = (event: KeyboardEvent) => {
      if (isSelected && $isNodeSelection($getSelection())) {
        event.preventDefault();
        const node = $getNodeByKey(nodeKey);
        if ($isAudioNode(node)) {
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
        if ($isAudioNode(node)) {
          event.preventDefault();
          return true;
        }
      }
      return false;
    };

    const onEscape = () => {
      if (isSelected) {
        const node = $getNodeByKey(nodeKey);
        if ($isAudioNode(node)) {
          clearSelection();
          setSelected(false);
          return true;
        }
      }
      return false;
    };

    const unregister = mergeRegister(
      editor.registerCommand<MouseEvent>(
        CLICK_COMMAND,
        (event) => {
          // Claims click so Lexical doesn't override selection handled by
          // handleWrapperClick/onAudioFocus.
          return !!(
            (audioRef.current &&
              audioRef.current.contains(event.target as Node)) ||
            (containerRef.current &&
              containerRef.current.contains(event.target as Node))
          );
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        DRAGSTART_COMMAND,
        (event) => {
          if (event.target === audioRef.current) {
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
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          return false;
        },
        COMMAND_PRIORITY_LOW,
      ),
    );

    return () => {
      unregister();
    };
  }, [clearSelection, editor, isSelected, nodeKey, setSelected]);

  const isFocused = isSelected;

  /* The browser's built-in audio controls were catching clicks
    before our onClick. Two methods to work around this:
   - handleWrapperClick: handles clicks on the empty space around the bar
   - onAudioFocus: handles clicks on the bar itself, by watching for focus
    instead of the click
    Note: shift-click to multi-select only works through handleWrapperClick,
*/
  const handleWrapperClick = (e: React.MouseEvent) => {
    selectAudio(e.shiftKey);
  };

  const onAudioFocus = () => {
    if (!isSelected) {
      selectAudio(false);
    }
  };

  return (
    <React.Suspense fallback={null}>
      <div
        ref={containerRef}
        onClick={handleWrapperClick}
        style={{
          position: 'relative',
          display: 'block',
          width: '100%',
          cursor: 'pointer',
          ...blockEditor.audio,
          ...(isFocused && blockEditor.selectedAudio),
        }}
      >
        <audio
          className={styles.audioNode}
          src={src}
          title={title}
          ref={audioRef}
          controls
          muted={false}
          onFocus={onAudioFocus}
          data-audio-id={id}
          data-caption-src={captionSrc}
          data-caption-text={!captionSrc ? captionText : undefined}
          style={{
            display: 'block',
            maxWidth: '100%',
            width: '100%',
            height: blockEditor.audioControlHeight,
            pointerEvents: 'auto',
          }}
        />
        <AudioTranscript
          captionSrc={resolvedCaptionSrc}
          fallbackText={captionText}
          audioRef={audioRef}
        />
      </div>
    </React.Suspense>
  );
}

export interface AudioEditorProps {
  src: string;
  title?: string;
  nodeKey: NodeKey;
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  id: string;
  autoplay: boolean;
  captionSrc?: string;
  /** Back-compat: legacy inline transcript text, rendered read-only. */
  captionText?: string;
}

export function AudioEditor({
  src: source,
  title,
  nodeKey,
  rest,
  id,
  autoplay,
  captionSrc: caption,
  captionText,
}: AudioEditorProps): JSX.Element {
  const src = isSlideAddress(source, 'media') ? source : '';
  const captionSrc =
    caption && isSlideAddress(caption, 'media') ? caption : undefined;
  const [audioFilePath] = useCellValues(audioFilePath$);
  const [Placeholder] = useCellValues(audioPlaceholder$);
  const [EditAudioToolbar] = useCellValues(editAudioToolbarComponent$);
  const [disableSettingsButton] = useCellValues(disableAudioSettingsButton$);
  const [audioPreviewHandler] = useCellValues(audioPreviewHandler$);
  const [previewSrc, setPreviewSrc] = React.useState(src);
  const [previewCaptionSrc, setPreviewCaptionSrc] = React.useState<
    string | undefined
  >(captionSrc);
  const [isSelected] = useLexicalNodeSelection(nodeKey);

  React.useEffect(() => {
    if (audioPreviewHandler && src.startsWith('./')) {
      audioPreviewHandler(src)
        .then((blobUrl) => {
          setPreviewSrc(blobUrl);
        })
        .catch((err) => {
          console.error('[AudioEditor] Preview handler error:', err);
          setPreviewSrc(src);
        });
    } else {
      setPreviewSrc(src);
    }
  }, [src, audioPreviewHandler, audioFilePath]);

  // Resolve the caption source the same way as the audio source — in the
  // builder it must be turned into a blob URL, while in the player the
  // relative path is directly fetchable.
  React.useEffect(() => {
    if (!captionSrc) {
      setPreviewCaptionSrc(undefined);
      return;
    }
    if (audioPreviewHandler && captionSrc.startsWith('./')) {
      audioPreviewHandler(captionSrc)
        .then((blobUrl) => {
          setPreviewCaptionSrc(blobUrl);
        })
        .catch((err) => {
          console.error('[AudioEditor] Caption preview handler error:', err);
          setPreviewCaptionSrc(captionSrc);
        });
    } else {
      setPreviewCaptionSrc(captionSrc);
    }
  }, [captionSrc, audioPreviewHandler, audioFilePath]);

  const isLocal = src.startsWith('./');
  const initialAudioPath = isLocal ? src : null;
  // Extract just the filename from the relative path
  const fileName = src.split('/').pop() || src;
  const audioSource = isLocal ? `${audioFilePath}/${fileName}` : src;
  const shouldShowToolbar =
    isSelected && !disableSettingsButton && EditAudioToolbar;

  return (
    <React.Suspense fallback={Placeholder ? <Placeholder /> : null}>
      <div style={{ position: 'relative', display: 'block', width: '100%' }}>
        <AudioComponent
          src={previewSrc || audioSource}
          title={title}
          nodeKey={nodeKey}
          id={id}
          captionSrc={captionSrc}
          resolvedCaptionSrc={previewCaptionSrc}
          captionText={captionText}
        />
        {shouldShowToolbar && (
          <EditAudioToolbar
            nodeKey={nodeKey}
            audioSource={source}
            initialAudioPath={initialAudioPath}
            title={title || ''}
            rest={rest}
            autoplay={autoplay}
            captionSrc={caption}
          />
        )}
      </div>
    </React.Suspense>
  );
}
