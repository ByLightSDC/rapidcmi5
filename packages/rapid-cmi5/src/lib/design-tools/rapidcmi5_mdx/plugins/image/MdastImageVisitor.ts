import type { MdxJsxAttribute } from 'mdast-util-mdx-jsx';
import * as Mdast from 'mdast';
import { MdastImportVisitor } from '@mdxeditor/editor';
import { $createLinkNode } from '@lexical/link';
import { parseMediaSize } from '@rapid-cmi5/cmi5-build-common';
import { getAttributeValue } from '../mediaContent';
import { $createImageNode } from './ImageNode';
import { $keepLinkAttributes, getLinkAttributes } from './linkAttributes';
import { MdxJsxTextElement, MdxJsxFlowElement } from 'mdast-util-mdx';
import { $createParagraphNode, ElementNode, RootNode } from 'lexical';

// data-* HTML attribute names → camelCase rest attr names
const dataAttrToNameMap: Record<string, string> = {
  'data-content-width': 'contentWidth',
  'data-text-align': 'textAlign',
};

//![alt text](url "title")
export const MdastImageVisitor: MdastImportVisitor<Mdast.Image> = {
  testNode: 'image',
  visitNode({ mdastNode, actions }) {
    actions.addAndStepInto(
      $createImageNode({
        src: mdastNode.url,
        altText: mdastNode.alt ?? '',
        title: mdastNode.title ?? '',
        // Note: Basic markdown images don't have data-image-id, they'll get a new GUID
      }),
    );
  },
};

type JsxElement = MdxJsxTextElement | MdxJsxFlowElement;

const isJsxElement = (node: Mdast.Nodes): node is JsxElement =>
  node.type === 'mdxJsxTextElement' || node.type === 'mdxJsxFlowElement';

const mediaElements = ['img', 'video', 'audio'];
/** The elements that show an icon when nothing is inside them. */
const iconElements = ['i', 'span', 'b', 'em'];

/**
 * Moves a link that spans several lines into the blocks it contains, because a
 * link node can hold only inline content. Blocks without inline content, such
 * as code, are kept without the link. Only the first of the new links keeps the
 * id, which has to be unique.
 */
const moveLinkIntoBlock = (
  link: JsxElement,
  block: Mdast.Nodes,
): Mdast.Nodes => {
  const wrap = (children: Mdast.Nodes[]) => {
    const part = { ...link, type: 'mdxJsxTextElement', children };
    link.attributes = link.attributes.filter(
      (attribute) =>
        attribute.type !== 'mdxJsxAttribute' || attribute.name !== 'id',
    );
    return part as MdxJsxTextElement;
  };

  if (
    block.type === 'paragraph' ||
    block.type === 'heading' ||
    block.type === 'tableCell'
  ) {
    return { ...block, children: [wrap(block.children)] };
  }
  if (isJsxElement(block)) {
    const name = block.name ?? '';
    if (mediaElements.includes(name)) {
      return { type: 'paragraph', children: [wrap([block])] };
    }
    if (iconElements.includes(name) && block.children.length === 0) {
      const icon = { ...block, type: 'mdxJsxTextElement' } as MdxJsxTextElement;
      return { type: 'paragraph', children: [wrap([icon])] };
    }
  }
  if ('children' in block) {
    return {
      ...block,
      children: block.children.map((child) => moveLinkIntoBlock(link, child)),
    } as Mdast.Nodes;
  }
  return block;
};

type JsxVisitParams = Parameters<
  MdastImportVisitor<JsxElement>['visitNode']
>[0];

/**
 * Imports an <a> element as the same link node that a Markdown link becomes.
 * An anchor without a target keeps its content and adds no link.
 */
const $importLink = ({ mdastNode, lexicalParent, actions }: JsxVisitParams) => {
  // An attribute written as a JSX expression has an object as its value.
  const href = getAttributeValue(mdastNode, 'href');
  const title = getAttributeValue(mdastNode, 'title');

  // The children read their formatting from this element, so it has to pass on
  // what it inherits.
  actions.addFormatting(
    actions.getParentFormatting() as Parameters<
      typeof actions.addFormatting
    >[0],
    mdastNode,
  );
  actions.addStyle(actions.getParentStyle(), mdastNode);

  if (typeof href !== 'string') {
    actions.visitChildren(mdastNode, lexicalParent);
  } else if (mdastNode.type === 'mdxJsxFlowElement') {
    const link = { ...mdastNode };
    const children = mdastNode.children.map((child) =>
      moveLinkIntoBlock(link, child),
    );
    actions.visitChildren(
      { ...mdastNode, children } as MdxJsxFlowElement,
      lexicalParent,
    );
  } else {
    const link = $createLinkNode(href, {
      title: typeof title === 'string' ? title : undefined,
    });
    $keepLinkAttributes(link, mdastNode);
    (lexicalParent as ElementNode).append(link);
    actions.visitChildren(mdastNode, link);
  }
};

/**
 * Runs an import and tells whether the editor supports every node in it. Nodes
 * that were added before an unsupported one are left for the caller to remove.
 */
const $canImport = (runImport: () => void) => {
  try {
    runImport();
    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.name === 'UnrecognizedMarkdownConstructError'
    ) {
      return false;
    }
    throw error;
  }
};

const isDirective = (node: Mdast.Nodes) =>
  ['textDirective', 'leafDirective', 'containerDirective'].includes(node.type);

/**
 * Removes the nodes that the editor cannot import, at any depth, and keeps what
 * is next to them. A node is tested by importing it into a paragraph that is
 * never added to the document. Only elements, directives and nodes without a
 * list of children are tested, because others, such as a list item, can be
 * imported only into their own parent.
 */
const $removeUnsupported = (
  nodes: Mdast.Nodes[],
  actions: JsxVisitParams['actions'],
): Mdast.Nodes[] => {
  const $isSupported = (node: Mdast.Nodes) =>
    $canImport(() =>
      actions.visitChildren(
        { type: 'paragraph', children: [node] } as Mdast.Paragraph,
        $createParagraphNode(),
      ),
    );

  return nodes.flatMap((node) => {
    if (!('children' in node) || isDirective(node)) {
      return $isSupported(node) ? [node] : [];
    }
    const isElement = isJsxElement(node);
    if (isElement ? $isSupported(node) : node.children.length === 0) {
      return [node];
    }
    const children = $removeUnsupported(node.children, actions);
    const remaining = { ...node, children } as Mdast.Nodes;
    return children.length > 0 && (!isElement || $isSupported(remaining))
      ? [remaining]
      : [];
  });
};

const isBlank = (node: Mdast.Nodes): boolean => {
  if (node.type === 'text') {
    return node.value.trim() === '';
  }
  if (!('children' in node) || isDirective(node)) {
    return false;
  }
  // An element without children, such as an image, shows something itself.
  return node.children.length > 0
    ? node.children.every(isBlank)
    : !isJsxElement(node);
};

/**
 * Puts the words of a picture in its place when it has no file, because such a
 * picture shows nothing else. One without words is left out.
 */
const showMissingPicture = (node: Mdast.Nodes): Mdast.Nodes[] => {
  if (
    isJsxElement(node) &&
    node.name === 'img' &&
    !getAttributeValue(node, 'src')
  ) {
    const value = getAttributeValue(node, 'alt');
    if (typeof value !== 'string' || !value.trim()) {
      return [];
    }
    const text: Mdast.Text = { type: 'text', value };
    return node.type === 'mdxJsxFlowElement'
      ? [{ type: 'paragraph', children: [text] }]
      : [text];
  }
  return 'children' in node
    ? [
        {
          ...node,
          children: node.children.flatMap(showMissingPicture),
        } as Mdast.Nodes,
      ]
    : [node];
};

/**
 * Imports a link without the elements that the editor cannot import, such as an
 * inline svg, because their error would stop the whole slide from being edited
 * and saved. The link is left out when nothing else is in it. A link is tried
 * in a paragraph that is never added to the document, because a list places its
 * items beside the parent, where a failed import could not be taken back.
 */
const $importSupportedLink = (params: JsxVisitParams) => {
  const { mdastNode, actions } = params;
  const $isSupported = (link: JsxElement) =>
    $canImport(() =>
      $importLink({
        ...params,
        mdastNode: link,
        lexicalParent: $createParagraphNode(),
      }),
    );
  const withChildren = (children: Mdast.Nodes[]) =>
    ({ ...mdastNode, children }) as JsxElement;

  const shown = withChildren(mdastNode.children.flatMap(showMissingPicture));
  const isEmptied =
    shown.children.every(isBlank) && !mdastNode.children.every(isBlank);
  if (!isEmptied && $isSupported(shown)) {
    $importLink({ ...params, mdastNode: shown });
    return;
  }

  const rest = withChildren($removeUnsupported(shown.children, actions));
  if (!rest.children.every(isBlank) && $isSupported(rest)) {
    $importLink({ ...params, mdastNode: rest });
  }
};

/**
 * Tells whether a picture can hold the link itself. It has room for the address
 * only and is always written with a target that opens a new window.
 */
const isPictureLink = (link: JsxElement) =>
  getLinkAttributes(link).every(
    ({ name, value }) =>
      name === 'href' || (name === 'target' && value === '_blank'),
  );

//<img <a href
export const MdastJsxImageVisitor: MdastImportVisitor<
  MdxJsxTextElement | MdxJsxFlowElement
> = {
  testNode: (node) => {
    return (
      (node.type === 'mdxJsxTextElement' ||
        node.type === 'mdxJsxFlowElement') &&
      (node.name === 'img' || node.name === 'a')
    );
  },
  visitNode(params) {
    const { mdastNode, lexicalParent } = params;
    let imageNode: JsxElement = mdastNode;
    let href = undefined;
    if (mdastNode.name === 'a') {
      const [child] = mdastNode.children;
      if (
        mdastNode.children.length !== 1 ||
        !isJsxElement(child) ||
        child.name !== 'img' ||
        !getAttributeValue(child, 'src') ||
        typeof getAttributeValue(mdastNode, 'title') === 'string' ||
        !isPictureLink(mdastNode)
      ) {
        $importSupportedLink(params);
        return;
      }
      imageNode = child;
      href = getAttributeValue(mdastNode, 'href');
    }

    const src = getAttributeValue(imageNode, 'src');
    if (!src) {
      return;
    }

    const altText = getAttributeValue(imageNode, 'alt') ?? '';
    const title = getAttributeValue(imageNode, 'title');
    const height = getAttributeValue(imageNode, 'height');
    const width = getAttributeValue(imageNode, 'width');
    const id = getAttributeValue(imageNode, 'id');
    if (!href) {
      //if not found in a parent <a then look here
      href = getAttributeValue(imageNode, 'href');
    }

    const excluded = ['src', 'alt', 'title', 'height', 'width', 'href', 'id'];
    const rest = imageNode.attributes
      .filter(
        (a): a is MdxJsxAttribute =>
          a.type === 'mdxJsxAttribute' && !excluded.includes(a.name),
      )
      .map((a) => ({
        ...a,
        name: dataAttrToNameMap[a.name] ?? a.name,
      }));

    const image = $createImageNode({
      src,
      altText,
      title,
      width: parseMediaSize(width),
      height: parseMediaSize(height),
      rest,
      href,
      id,
    });

    if (lexicalParent.getType() === 'root') {
      const paragraph = $createParagraphNode();
      paragraph.append(image);
      (lexicalParent as RootNode).append(paragraph);
    } else {
      (lexicalParent as RootNode).append(image);
    }
  },
};
