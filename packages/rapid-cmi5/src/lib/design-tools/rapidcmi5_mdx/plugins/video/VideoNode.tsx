import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import type {
  DOMConversionMap,
  DOMConversionOutput,
  DOMExportOutput,
  EditorConfig,
  LexicalEditor,
  LexicalNode,
  NodeKey,
  SerializedLexicalNode,
  Spread,
} from 'lexical';

import { DecoratorNode } from 'lexical';
import { VideoEditor } from './VideoEditor';
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';
import {
  getCaptionTrackSrc,
  getSourceSrc,
  MediaContent,
  withCaptionTrack,
  withoutSources,
} from '../mediaContent';

function convertVideoElement(domNode: Node): null | DOMConversionOutput {
  if (domNode instanceof HTMLVideoElement) {
    const { src, title, width, height, autoplay } = domNode;
    const node = $createVideoNode({ src, title, width, height, autoplay });
    return { node };
  }
  return null;
}

/**
 * A serialized representation of a {@link VideoNode}.
 * @group Video
 */
export type SerializedVideoNode = Spread<
  {
    title?: string;
    width?: number | string;
    height?: number | string;
    src: string;
    rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
    videoId?: string; // Unique persistent ID for animation targeting
    autoplay?: boolean;
    captionSrc?: string;
    /** What the author wrote between the tags. */
    content?: MediaContent;
    type: 'video';
    version: 1;
  },
  SerializedLexicalNode
>;

/**
 * A lexical node that represents a video. Use {@link "$createVideoNode"} to construct one.
 * @group Video
 */
export class VideoNode extends DecoratorNode<JSX.Element> {
  /** @internal */
  __src: string;
  /** @internal */
  __title: string | undefined;
  /** @internal */
  __width: number | string;
  /** @internal */
  __height: number | string;
  /** @internal */
  __videoId: string; // Unique persistent ID for animation targeting
  /** @internal */
  __autoplay: boolean;
  /** @internal */
  __captionSrc: string | undefined;
  /** @internal */
  __content: MediaContent | undefined;

  /** @internal */
  __rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];

  /** @internal */
  static override getType(): string {
    return 'video';
  }

  /** @internal */
  static override clone(node: VideoNode): VideoNode {
    const cloned = new VideoNode(
      node.__src,
      node.__title,
      node.__width,
      node.__height,
      node.__rest,
      node.__key,
      undefined,
      node.__autoplay,
      node.__captionSrc,
      node.__content,
    );
    cloned.__videoId = node.__videoId; // Preserve videoId on clone
    return cloned;
  }

  /** @internal */
  static override importJSON(serializedNode: SerializedVideoNode): VideoNode {
    const {
      title,
      src,
      width,
      rest,
      height,
      videoId,
      autoplay,
      captionSrc,
      content,
    } = serializedNode;
    const node = $createVideoNode({
      title,
      src,
      height,
      width,
      rest,
      videoId,
      autoplay,
      captionSrc,
      content,
    });
    return node;
  }

  /** @internal */
  override exportDOM(): DOMExportOutput {
    const element = document.createElement('video');
    if (isSlideAddress(this.getSrc(), 'media'))
      element.setAttribute('src', this.getSrc());
    element.setAttribute('controls', 'true');
    if (this.__title) {
      element.setAttribute('title', this.__title);
    }
    if (this.__width) {
      element.setAttribute('width', this.__width.toString());
    }
    if (this.__height) {
      element.setAttribute('height', this.__height.toString());
    }
    if (this.__autoplay) {
      element.setAttribute('autoplay', 'true');
      element.setAttribute('muted', 'true');
    }
    return { element };
  }

  /** @internal */
  static override importDOM(): DOMConversionMap | null {
    return {
      video: () => ({
        conversion: convertVideoElement,
        priority: 0,
      }),
    };
  }

  /**
   * Constructs a new {@link VideoNode} with the specified video parameters.
   * Use {@link $createVideoNode} to construct one.
   */
  constructor(
    src: string,
    title: string | undefined,
    width?: number | string,
    height?: number | string,
    rest?: (MdxJsxAttribute | MdxJsxExpressionAttribute)[],
    key?: NodeKey,
    videoId?: string,
    autoplay?: boolean,
    captionSrc?: string,
    content?: MediaContent,
  ) {
    super(key);
    this.__src = src;
    this.__title = title;
    this.__width = width ? width : 'inherit';
    this.__height = height ? height : 'inherit';
    this.__rest = rest ?? [];
    // Generate or restore unique videoId for animation targeting
    this.__videoId = videoId || this.generateVideoId();
    this.__autoplay = autoplay ?? false;
    this.__captionSrc = captionSrc;
    this.__content = content;
  }

  /** @internal */
  private generateVideoId(): string {
    // Use crypto.randomUUID() if available, otherwise fallback to timestamp + random
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    // Fallback for older browsers
    return `vid-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /** @internal */
  override exportJSON(): SerializedVideoNode {
    return {
      title: this.getTitle(),
      height: this.__height === 'inherit' ? 0 : this.__height,
      width: this.__width === 'inherit' ? 0 : this.__width,
      src: this.__src,
      rest: this.__rest,
      videoId: this.__videoId,
      autoplay: this.__autoplay,
      captionSrc: this.__captionSrc,
      content: this.__content,
      type: 'video',
      version: 1,
    };
  }

  /**
   * Sets the video dimensions. A number is a size in pixels, and inherit
   * leaves the video at its own size.
   */
  setWidthAndHeight(width: number | string, height: number | string): void {
    const writable = this.getWritable();
    writable.__width = width;
    writable.__height = height;
  }

  /** @internal */
  override createDOM(config: EditorConfig): HTMLElement {
    const span = document.createElement('span');
    const theme = config.theme;
    const className = theme.video;
    if (className !== undefined) {
      span.className = className;
    }
    return span;
  }

  /** @internal */
  override updateDOM(): false {
    return false;
  }

  /** Gives the file, which can be named by a source inside the element. */
  getSrc(): string {
    return this.__src || (getSourceSrc(this.__content) ?? '');
  }

  /** Gives the file that the element names itself. */
  getOwnSrc(): string {
    return this.__src;
  }

  getContent(): MediaContent | undefined {
    return this.__content;
  }

  getTitle(): string | undefined {
    return this.__title;
  }

  getHeight(): number | string {
    return this.__height;
  }

  getWidth(): number | string {
    return this.__width;
  }

  getRest(): (MdxJsxAttribute | MdxJsxExpressionAttribute)[] {
    return this.__rest;
  }

  getVideoId(): string {
    return this.__videoId;
  }

  getAutoplay(): boolean {
    return this.__autoplay;
  }

  setTitle(title: string | undefined): void {
    this.getWritable().__title = title;
  }

  /** Sets another file. It takes the place of the sources in the element. */
  setSrc(src: string): void {
    if (src === this.getSrc()) return;
    const writable = this.getWritable();
    writable.__src = src;
    writable.__content = withoutSources(writable.__content);
  }

  setRest(
    rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[] | undefined,
  ): void {
    this.getWritable().__rest = rest ?? [];
  }

  setAutoplay(autoplay: boolean): void {
    this.getWritable().__autoplay = autoplay;
  }

  /** Gives the caption file, which can be named by a track in the element. */
  getCaptionSrc(): string | undefined {
    return this.__captionSrc || getCaptionTrackSrc(this.__content);
  }

  /** Gives the caption file that the element names itself. */
  getOwnCaptionSrc(): string | undefined {
    return this.__captionSrc;
  }

  /** Sets another caption file, in the track that names the present one. */
  setCaptionSrc(captionSrc: string | undefined): void {
    const current = this.getCaptionSrc();
    if ((captionSrc || undefined) === (current || undefined)) return;
    const writable = this.getWritable();
    if (current) {
      writable.__content = withCaptionTrack(
        writable.__content,
        current,
        captionSrc,
      );
    }
    if (this.__captionSrc || !current) {
      writable.__captionSrc = captionSrc;
    }
  }

  /** @internal */
  shouldBeSerializedAsElement(): boolean {
    // ALWAYS serialize as HTML element to preserve videoId for animations!
    // Previously only returned true for videos with custom dimensions or attributes,
    // but we need the data-video-id attribute on ALL videos for animation persistence.
    return true;
  }

  /** @internal */
  override decorate(_parentEditor: LexicalEditor): JSX.Element {
    return (
      <VideoEditor
        src={this.getSrc()}
        title={this.getTitle()}
        nodeKey={this.getKey()}
        width={this.__width}
        height={this.__height}
        rest={this.__rest}
        videoId={this.__videoId}
        autoplay={this.__autoplay}
        captionSrc={this.getCaptionSrc()}
      />
    );
  }
}

/**
 * The parameters used to create a {@link VideoNode} through {@link $createVideoNode}.
 * @group Video
 */
export interface CreateVideoNodeParameters {
  width?: number | string;
  height?: number | string;
  title?: string;
  key?: NodeKey;
  rest?: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  src: string;
  videoId?: string;
  autoplay?: boolean;
  captionSrc?: string;
  /** What the author wrote between the tags. */
  content?: MediaContent;
}

/**
 * Creates a {@link VideoNode}.
 * @param params - The video attributes.
 * @group Video
 */
export function $createVideoNode(params: CreateVideoNodeParameters): VideoNode {
  const {
    title,
    src,
    key,
    width,
    height,
    rest,
    videoId,
    autoplay,
    captionSrc,
    content,
  } = params;
  return new VideoNode(
    src,
    title,
    width,
    height,
    rest,
    key,
    videoId,
    autoplay,
    captionSrc,
    content,
  );
}

/**
 * Returns true if the node is a {@link VideoNode}.
 * @group Video
 */
export function $isVideoNode(
  node: LexicalNode | null | undefined,
): node is VideoNode {
  return node instanceof VideoNode;
}
