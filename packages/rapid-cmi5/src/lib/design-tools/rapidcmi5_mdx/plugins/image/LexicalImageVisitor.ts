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
  if (img.hasAttribute('src')) {
    return `${openTag}/>`;
  }
  return `${openTag} src="${escapeAttribute(imgSource)}" />`;
};

export const LexicalImageVisitor: LexicalExportVisitor<
  ImageNode,
  Mdast.Image | Mdast.Html | Mdast.Link
> = {
  testLexicalNode: $isImageNode,
  visitLexicalNode({ mdastParent, lexicalNode, actions }) {
    const src = lexicalNode.getSrc();
    const alt = lexicalNode.getAltText();
    const title = lexicalNode.getTitle();
    const href = lexicalNode.getHref();
    const rest = lexicalNode.getRest();
    const width = lexicalNode.getWidth();
    const height = lexicalNode.getHeight();
    const id = lexicalNode.getId(); // ✅ Get id for persistence

    const imageMdast: Mdast.Image = {
      type: 'image',
      url: src,
      alt: alt,
      title: title ?? null,
    };

    if (href) {
      // Handle linked images
      if (!lexicalNode.shouldBeSerializedAsElement()) {
        // Simple case: Export as MDAST link with image child (renders as [![alt](src)](href))
        actions.appendToParent(mdastParent, {
          type: 'link',
          url: href,
          children: [imageMdast],
        });
      } else {
        // Complex case: Export as HTML <a><img ... /></a>
        const img = new Image();
        if (typeof width === 'number') {
          img.width = width;
        }
        if (typeof height === 'number') {
          img.height = height;
        }
        img.alt = alt;
        if (title) {
          img.title = title;
        }
        if (id) {
          img.id = id;
        }
        for (const attr of rest) {
          if (
            attr.type === 'mdxJsxAttribute' &&
            typeof attr.value === 'string'
          ) {
            const htmlAttrName = attrToDataMap[attr.name] ?? attr.name;
            img.setAttribute(htmlAttrName, attr.value);
          }
        }
        // ❌ DO NOT set img.src - it resolves blob URLs!
        // img.src = src;

        const imgHtml = getOuterImgHtml(img, src);
        const linkedHtml = `<a href="${escapeAttribute(href)}" target="_blank">${imgHtml}</a>`;
        actions.appendToParent(mdastParent, {
          type: 'html',
          value: linkedHtml,
        });
      }
    } else {
      // Handle unlinked images (existing logic, but using HTML for complex cases)
      if (!lexicalNode.shouldBeSerializedAsElement()) {
        actions.appendToParent(mdastParent, imageMdast);
      } else {
        // Complex unlinked: Export as HTML <img ... />
        const img = new Image();
        if (typeof width === 'number') {
          img.width = width;
        }
        if (typeof height === 'number') {
          img.height = height;
        }
        img.alt = alt;
        if (title) {
          img.title = title;
        }
        if (id) {
          img.id = id;
        }
        for (const attr of rest) {
          if (
            attr.type === 'mdxJsxAttribute' &&
            typeof attr.value === 'string'
          ) {
            const htmlAttrName = attrToDataMap[attr.name] ?? attr.name;
            img.setAttribute(htmlAttrName, attr.value);
          }
        }

        // ❌ DO NOT set img.src - it resolves blob URLs!
        // img.src = src;
        const imgHtml = getOuterImgHtml(img, src);
        actions.appendToParent(mdastParent, {
          type: 'html',
          value: imgHtml,
        });
      }
    }
  },
};
