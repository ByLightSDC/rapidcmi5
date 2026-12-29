import * as Mdast from 'mdast';
import { LexicalExportVisitor } from '@mdxeditor/editor';
import { ImageNode, $isImageNode } from './ImageNode';

// camelCase rest attr names → data-* HTML attribute names that survive MDX parsing
const attrToDataMap: Record<string, string> = {
  contentWidth: 'data-content-width',
  textAlign: 'data-text-align',
};

// The value is converted first because an attribute that was written as a JSX
// expression arrives as an object, and saving must not fail on it.
const escapeAttribute = (value: string) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/**
 * Replaces > with /> At the end of an html tag
 * because > is not suppported by MdxEditor
 * / starts and ends the regex pattern.
 * > matches the literal closing angle bracket
 *
 * @param img element that holds every attribute except the source
 * @param imgSource path that is written as the src attribute
 * @returns
 */
const getOuterImgHtml = (img: HTMLImageElement, imgSource: string) => {
  const openTag = img.outerHTML.replace(/>$/, '');
  if (!imgSource) return `${openTag} />`;
  if (img.hasAttribute('src')) return `${openTag}/>`;
  return `${openTag} src="${escapeAttribute(imgSource)}" />`;
};

/** Writes a picture as an element with every attribute that it has. */
const getImageHtml = (node: ImageNode) => {
  const img = new Image();
  // Reserve the positions of the placeholder attributes before filling in the fields.
  if (!node.getSrc()) {
    for (const attr of node.getRest()) {
      if (attr.type === 'mdxJsxAttribute') {
        img.setAttribute(attrToDataMap[attr.name] ?? attr.name, '');
      }
    }
  }
  for (const [name, size] of [
    ['width', node.getWidth()],
    ['height', node.getHeight()],
  ] as const) {
    if (typeof size === 'number') {
      img[name] = size;
    } else if (size !== 'inherit') {
      img.setAttribute(name, size);
    }
  }
  if (node.getSrc() || node.getAltText()) img.alt = node.getAltText();
  const title = node.getTitle();
  if (title) {
    img.title = title;
  }
  const id = node.getId();
  if (id) {
    img.id = id;
  }
  for (const attr of node.getRest()) {
    if (attr.type !== 'mdxJsxAttribute') continue;
    if (['src', 'alt', 'title', 'height', 'width', 'id'].includes(attr.name))
      continue;
    const name = attrToDataMap[attr.name] ?? attr.name;
    if (typeof attr.value === 'string') {
      img.setAttribute(name, attr.value);
    } else if (!attr.value) {
      // An attribute without a value, such as hidden, means the same as an empty one.
      img.setAttribute(name, '');
    }
  }
  // A real source is not set on the element, because that would resolve blob URLs.
  return getOuterImgHtml(img, node.getSrc());
};

export const LexicalImageVisitor: LexicalExportVisitor<
  ImageNode,
  Mdast.Image | Mdast.Html | Mdast.Link
> = {
  testLexicalNode: $isImageNode,
  visitLexicalNode({ mdastParent, lexicalNode, actions }) {
    const href = lexicalNode.getHref();

    if (lexicalNode.shouldBeSerializedAsElement()) {
      const imgHtml = getImageHtml(lexicalNode);
      actions.appendToParent(mdastParent, {
        type: 'html',
        value: href
          ? `<a href="${escapeAttribute(href)}" target="_blank">${imgHtml}</a>`
          : imgHtml,
      });
      return;
    }

    const image: Mdast.Image = {
      type: 'image',
      url: lexicalNode.getSrc(),
      alt: lexicalNode.getAltText(),
      title: lexicalNode.getTitle() ?? null,
    };
    // A linked picture is written as [![alt](src)](href).
    actions.appendToParent(
      mdastParent,
      href ? { type: 'link', url: href, children: [image] } : image,
    );
  },
};
