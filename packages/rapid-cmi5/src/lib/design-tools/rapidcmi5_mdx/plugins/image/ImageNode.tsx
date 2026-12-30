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
import { ImageEditor } from './ImageEditor';
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';

import { useTimeStampUUID } from '@rapid-cmi5/ui';

// This hook is called when the module loads, outside any component. It works
// only because useTimeStampUUID calls no React hooks itself.
// eslint-disable-next-line react-hooks/rules-of-hooks
const { generateId } = useTimeStampUUID();

function convertImageElement(domNode: Node): null | DOMConversionOutput {
  if (domNode instanceof HTMLImageElement) {
    const { alt: altText, src, title, width, height } = domNode;
    // `id` is deliberately not carried over: this DOM conversion runs on paste,
    // where reusing the source id would produce two images sharing a GUID.
    // Document load restores ids through the Mdast import visitors instead.
    const node = $createImageNode({ altText, src, title, width, height });
    return { node };
  }
  return null;
}

/**
 * A serialized representation of an {@link ImageNode}.
 * @group Image
 */
export type SerializedImageNode = Spread<
  {
    altText: string;
    title?: string;
    width?: number | string;
    height?: number | string;
    src: string;
    rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
    href?: string;
    id?: string; // Unique persistent ID for animation targeting
    type: 'image';
    version: 1;
  },
  SerializedLexicalNode
>;

/**
 * A lexical node that represents an image. Use {@link "$createImageNode"} to construct one.
 * @group Image
 */
export class ImageNode extends DecoratorNode<JSX.Element> {
  /** @internal */
  __src: string;
  /** @internal */
  __altText: string;
  /** @internal */
  __title: string | undefined;
  /** @internal */
  __width: number | string; // 'inherit' stands for no width
  /** @internal */
  __height: number | string;
  /** @internal */
  __href: string | undefined;
  /** @internal */
  __id: string | undefined; // Unique persistent ID for animation targeting

  /** @internal */
  __rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];

  /** @internal */
  static override getType(): string {
    return 'image';
  }

  /** @internal */
  static override clone(node: ImageNode): ImageNode {
    const cloned = new ImageNode(
      node.__src,
      node.__altText,
      node.__title,
      node.__width,
      node.__height,
      node.__rest,
      node.__href,
      node.__key,
      node.__id,
    );
    return cloned;
  }

  /** @internal */
  static override importJSON(serializedNode: SerializedImageNode): ImageNode {
    const { altText, title, src, width, rest, height, href } = serializedNode;
    // `id` is deliberately dropped: importJSON is the clipboard path, so a
    // pasted copy must mint its own GUID rather than clone the source's.
    // Document load goes through the Mdast import visitors, which pass the
    // saved id explicitly, so persisted ids survive a round trip.
    const node = $createImageNode({
      altText,
      title,
      src,
      height,
      width,
      rest,
      href,
    });
    return node;
  }

  /** @internal */
  override exportDOM(): DOMExportOutput {
    const element = document.createElement('img');
    if (isSlideAddress(this.__src, 'media'))
      element.setAttribute('src', this.__src);
    element.setAttribute('alt', this.__altText);
    if (this.__title) {
      element.setAttribute('title', this.__title);
    }
    if (this.__width) {
      element.setAttribute('width', this.__width.toString());
    }
    if (this.__height) {
      element.setAttribute('height', this.__height.toString());
    }
    if (this.__id) {
      element.setAttribute('id', this.__id.toString());
    }
    return { element };
  }

  /** @internal */
  static override importDOM(): DOMConversionMap | null {
    return {
      img: () => ({
        conversion: convertImageElement,
        priority: 0,
      }),
    };
  }

  /**
   * Constructs a new {@link ImageNode} with the specified image parameters.
   * Use {@link $createImageNode} to construct one.
   */
  constructor(
    src: string,
    altText: string,
    title: string | undefined,
    width?: number | string,
    height?: number | string,
    rest?: (MdxJsxAttribute | MdxJsxExpressionAttribute)[],
    href?: string,
    key?: NodeKey,
    id?: string,
  ) {
    super(key);
    this.__src = src;
    this.__title = title;
    this.__altText = altText;
    this.__width = width ? width : 'inherit';
    this.__height = height ? height : 'inherit';
    this.__rest = rest ?? [];
    this.__href = href;
    this.__id = id ?? generateId();
  }

  /** @internal */
  override exportJSON(): SerializedImageNode {
    return {
      altText: this.getAltText(),
      title: this.getTitle(),
      height: this.__height === 'inherit' ? 0 : this.__height,
      width: this.__width === 'inherit' ? 0 : this.__width,
      src: this.getSrc(),
      rest: this.__rest,
      href: this.__href,
      id: this.__id,
      type: 'image',
      version: 1,
    };
  }

  /**
   * Sets the image dimensions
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
    const className = theme.image;
    if (className !== undefined) {
      span.className = className;
    }

    return span;
  }

  /** @internal */
  override updateDOM(): false {
    return false;
  }

  getSrc(): string {
    return this.__src;
  }

  getAltText(): string {
    return this.__altText;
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

  getHref(): string | undefined {
    return this.__href;
  }

  getId(): string | undefined {
    return this.__id;
  }

  setTitle(title: string | undefined): void {
    this.getWritable().__title = title;
  }

  setSrc(src: string): void {
    this.getWritable().__src = src;
  }

  setAltText(altText: string | undefined): void {
    this.getWritable().__altText = altText ?? '';
  }

  setId(id: string): void {
    this.getWritable().__id = id;
  }

  setRest(
    rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[] | undefined,
  ): void {
    this.getWritable().__rest = rest ?? [];
  }

  setHref(href: string | undefined): void {
    this.getWritable().__href = href;
  }

  /** @internal */
  shouldBeSerializedAsElement(): boolean {
    // ALWAYS serialize as HTML element to preserve id for animations!
    // Previously only returned true for images with custom dimensions or attributes,
    // but we need the data-image-id attribute on ALL images for animation persistence.
    return true;
  }

  /** @internal */
  override decorate(_parentEditor: LexicalEditor): JSX.Element {
    return (
      <ImageEditor
        src={this.getSrc()}
        title={this.getTitle()}
        nodeKey={this.getKey()}
        width={this.__width}
        height={this.__height}
        alt={this.__altText}
        rest={this.__rest}
        href={this.__href}
        id={this.__id}
      />
    );
  }
}

/**
 * The parameters used to create an {@link ImageNode} through {@link $createImageNode}.
 * @group Image
 */
export interface CreateImageNodeParameters {
  altText: string;
  width?: number | string;
  height?: number | string;
  title?: string;
  key?: NodeKey;
  rest?: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  src: string;
  href?: string;
  id?: string; // Optional: restore from saved state, otherwise generates new
}

/**
 * Creates an {@link ImageNode}.
 * @param params - The image attributes.
 * @group Image
 */
export function $createImageNode(params: CreateImageNodeParameters): ImageNode {
  const { altText, title, src, key, width, height, rest, href, id } = params;
  return new ImageNode(src, altText, title, width, height, rest, href, key, id);
}

/**
 * Returns true if the node is an {@link ImageNode}.
 * @group Image
 */
export function $isImageNode(
  node: LexicalNode | null | undefined,
): node is ImageNode {
  return node instanceof ImageNode;
}
