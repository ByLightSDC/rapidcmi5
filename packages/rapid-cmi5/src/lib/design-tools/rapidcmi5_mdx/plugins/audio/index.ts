import { AudioPlaceholder } from './AudioPlaceholder';
import { $wrapNodeInElement } from '@lexical/utils';
import {
  Action,
  Cell,
  Signal,
  map,
  mapTo,
  withLatestFrom,
} from '@mdxeditor/gurx';
import {
  $createParagraphNode,
  $getNodeByKey,
  $insertNodes,
  $isRootOrShadowRoot,
  LexicalCommand,
  createCommand,
} from 'lexical';

import {
  realmPlugin,
  activeEditor$,
  addComposerChild$,
  addExportVisitor$,
  addImportVisitor$,
  addLexicalNode$,
} from '@mdxeditor/editor';

import { EditAudioToolbar, EditAudioToolbarProps } from './EditAudioToolbar';
import { AudioDialog } from './AudioDialog';
import {
  $createAudioNode,
  $isAudioNode,
  CreateAudioNodeParameters,
  AudioNode,
} from './AudioNode';
import { LexicalAudioVisitor } from './LexicalAudioVisitor';
import {
  MdastHtmlAudioVisitor,
  MdastJsxAudioVisitor,
} from './MdastAudioVisitor';
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';


export const audioUploadError$ = Signal<string>();
export const pendingAudioDialog$ = Cell<
  NewAudioDialogState | EditingAudioDialogState | null
>(null);

/**
 * @group Audio
 */
export type AudioUploadHandler = ((audio: File) => Promise<string>) | null;

/**
 * @group Audio
 */
export type AudioPreviewHandler =
  | ((audioSource: string) => Promise<string>)
  | null;

interface BaseAudioParameters {
  title?: string;
}

/**
 * @group Audio
 */
export interface FileAudioParameters extends BaseAudioParameters {
  file: File;
}

/**
 * @group Audio
 */
export interface SrcAudioParameters extends BaseAudioParameters {
  src: string;
  rest?: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  autoplay?: boolean;
  /** Caption file path (`.vtt` or `.txt`); content decides how it renders. */
  captionSrc?: string;
}

/**
 * @group Audio
 */
export type InsertAudioParameters = FileAudioParameters | SrcAudioParameters;

/**
 * @group Audio
 */
export interface SaveAudioParameters extends BaseAudioParameters {
  src?: string;
  file?: FileList;
  rest?: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  autoplay?: boolean;
  /** Existing caption file path (`.vtt` or `.txt`) chosen from the picker. */
  captionSrc?: string;
  /** Newly uploaded caption file to persist before saving. */
  captionFile?: FileList;
}

/**
 * The state of the audio dialog when it is inactive.
 * @group Audio
 */
export interface InactiveAudioDialogState {
  type: 'inactive';
}

/**
 * The state of the audio dialog when it is in new mode.
 * @group Audio
 */
export interface NewAudioDialogState {
  type: 'new';
}

/**
 * The state of the audio dialog when it is editing an existing node.
 * @group Audio
 */
export interface EditingAudioDialogState {
  type: 'editing';
  nodeKey: string;
  initialValues: Omit<SaveAudioParameters, 'file' | 'captionFile'>;
}

const internalInsertAudio$ = Signal<SrcAudioParameters>((r) => {
  r.sub(
    r.pipe(internalInsertAudio$, withLatestFrom(activeEditor$)),
    ([values, theEditor]) => {
      theEditor?.update(() => {
        const audioNode = $createAudioNode({
          src: values.src,
          title: values.title ?? '',
          rest: values.rest ?? [],
          autoplay: values.autoplay,
          captionSrc: values.captionSrc,
        });
        $insertNodes([audioNode]);
        if ($isRootOrShadowRoot(audioNode.getParentOrThrow())) {
          $wrapNodeInElement(audioNode, $createParagraphNode).selectEnd();
        }
      });
    },
  );
});

/**
 * A signal that inserts a new audio node with the published payload.
 * @group Audio
 */
export const insertAudio$ = Signal<InsertAudioParameters>((r) => {
  r.sub(
    r.pipe(insertAudio$, withLatestFrom(audioUploadHandler$)),
    ([values, audioUploadHandler]) => {
      const handler = (src: string) => {
        if (!src) return;
        r.pub(internalInsertAudio$, { ...values, src });
      };

      if ('file' in values) {
        audioUploadHandler?.(values.file)
          .then(handler)
          .catch(() => r.pub(audioUploadError$, values.file.name));
      } else {
        handler(values.src);
      }
    },
  );
});

/**
 * Holds the path for local file reading and writing.
 */
export const audioFilePath$ = Cell<string>('');

/**
 * Holds the audio upload handler callback.
 * @group Audio
 */
export const audioUploadHandler$ = Cell<AudioUploadHandler>(null);

/**
 * Holds the audio preview handler callback.
 * @group Audio
 */
export const audioPreviewHandler$ = Cell<AudioPreviewHandler>(null);

/**
 * Holds the audio placeholder.
 * @group Audio
 */
export const audioPlaceholder$ = Cell<typeof AudioPlaceholder | null>(null);

/**
 * Holds the current state of the audio dialog.
 * @group Audio
 */
export const audioDialogState$ = Cell<
  InactiveAudioDialogState | NewAudioDialogState | EditingAudioDialogState
>({ type: 'inactive' }, (r) => {
  r.sub(
    r.pipe(
      saveAudio$,
      withLatestFrom(activeEditor$, audioUploadHandler$, audioDialogState$),
    ),
    async ([values, theEditor, audioUploadHandler, dialogState]) => {
      if (
        !theEditor ||
        dialogState.type === 'inactive' ||
        r.getValue(pendingAudioDialog$) === dialogState
      ) {
        return;
      }

      const root = theEditor.getRootElement();
      const isCurrent = () =>
        r.getValue(audioDialogState$) === dialogState &&
        r.getValue(activeEditor$) === theEditor &&
        theEditor.getRootElement() === root;

      let file = values.file?.item(0);
      r.pub(pendingAudioDialog$, dialogState);
      try {
        const src = file ? await audioUploadHandler?.(file) : values.src;
        if (!src || !isCurrent()) return;

        // The transcript is a single caption file (`.vtt` or `.txt`). A new one
        // is stored first; otherwise the path from the picker is used, which
        // may be empty. Its content decides timed-vs-plain at render time.
        file = values.captionFile?.item(0);
        const captionSrc = file
          ? await audioUploadHandler?.(file)
          : values.captionSrc || undefined;
        if ((file && !captionSrc) || !isCurrent()) return;

        if (dialogState.type === 'editing') {
          theEditor.update(() => {
            const { nodeKey } = dialogState;
            const audioNode = $getNodeByKey(nodeKey);
            if (!$isAudioNode(audioNode) || !audioNode.isAttached()) return;

            audioNode.setTitle(values.title);
            audioNode.setSrc(src);
            audioNode.setRest(values.rest);
            audioNode.setAutoplay(values.autoplay ?? false);
            audioNode.setCaptionSrc(captionSrc);
            r.pub(audioDialogState$, { type: 'inactive' });
          });
        } else {
          r.pub(internalInsertAudio$, {
            ...values,
            src,
            captionSrc,
          });
          r.pub(audioDialogState$, { type: 'inactive' });
        }
      } catch {
        if (isCurrent()) r.pub(audioUploadError$, file?.name ?? 'audio');
      } finally {
        if (r.getValue(pendingAudioDialog$) === dialogState) {
          r.pub(pendingAudioDialog$, null);
        }
      }
    },
  );
});

/**
 * Opens the new audio dialog.
 * @group Audio
 */
export const openNewAudioDialog$ = Action((r) => {
  r.link(
    r.pipe(
      openNewAudioDialog$,
      map(() => ({ type: 'new' as const })),
    ),
    audioDialogState$,
  );
});

/**
 * Opens the edit audio dialog with the published parameters.
 * @group Audio
 */
export const openEditAudioDialog$ = Signal<
  Omit<EditingAudioDialogState, 'type'>
>((r) => {
  r.link(
    r.pipe(
      openEditAudioDialog$,
      map((payload) => ({ type: 'editing' as const, ...payload })),
    ),
    audioDialogState$,
  );
});

/**
 * Close the audio dialog.
 * @group Audio
 */
export const closeAudioDialog$ = Action((r) => {
  r.link(
    r.pipe(closeAudioDialog$, mapTo({ type: 'inactive' })),
    audioDialogState$,
  );
});

export const disableAudioSettingsButton$ = Cell<boolean>(false);

/**
 * Saves the data from the audio dialog
 * @group Audio
 */
export const saveAudio$ = Signal<SaveAudioParameters>();

/**
 * Holds the custom EditAudioToolbar component.
 * @group Audio
 */
export const editAudioToolbarComponent$ =
  Cell<React.FC<EditAudioToolbarProps>>(EditAudioToolbar);

/**
 * A plugin that adds support for audio.
 * @group Audio
 */
export const audioPlugin = realmPlugin<{
  audioUploadHandler?: AudioUploadHandler;
  disableAudioSettingsButton?: boolean;
  audioPreviewHandler?: AudioPreviewHandler;
  AudioDialog?: (() => JSX.Element) | React.FC;
  audioPlaceholder?: (() => JSX.Element) | null;
  audioFilePath?: string;
}>({
  init(realm, params) {
    realm.pubIn({
      [addImportVisitor$]: [MdastHtmlAudioVisitor, MdastJsxAudioVisitor],
      [addLexicalNode$]: AudioNode,
      [addExportVisitor$]: LexicalAudioVisitor,
      [addComposerChild$]: params?.AudioDialog ?? AudioDialog,
      [audioUploadHandler$]: params?.audioUploadHandler ?? null,
      [disableAudioSettingsButton$]: Boolean(
        params?.disableAudioSettingsButton,
      ),
      [audioPreviewHandler$]: params?.audioPreviewHandler ?? null,
      [audioPlaceholder$]: params?.audioPlaceholder ?? AudioPlaceholder,
      [audioFilePath$]: params?.audioFilePath,
    });
  },

  update(realm, params) {
    realm.pubIn({
      [audioUploadHandler$]: params?.audioUploadHandler ?? null,
      [audioPreviewHandler$]: params?.audioPreviewHandler ?? null,
      [audioPlaceholder$]: params?.audioPlaceholder ?? AudioPlaceholder,
      [audioFilePath$]: params?.audioFilePath,
    });
  },
});

/** @internal */
export type InsertAudioPayload = Readonly<CreateAudioNodeParameters>;

/**
 * @internal
 */
export const INSERT_AUDIO_COMMAND: LexicalCommand<InsertAudioPayload> =
  createCommand('INSERT_AUDIO_COMMAND');
