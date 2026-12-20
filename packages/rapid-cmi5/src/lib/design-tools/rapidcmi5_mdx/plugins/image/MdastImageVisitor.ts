import type { MdxJsxAttribute } from 'mdast-util-mdx-jsx';
import * as Mdast from 'mdast';
import { MdastImportVisitor } from '@mdxeditor/editor';
import { $createLinkNode } from '@lexical/link';
import { $createImageNode } from './ImageNode';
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

// might be needed to ensure <img from this Mdast.Html check also gets  visited in MdastJsxImageVisitor below
// i am not sure why, but I would like to understand
export const MdastHtmlImageVisitor: MdastImportVisitor<Mdast.Html> = {
  testNode: (node: Mdast.Nodes): node is Mdast.Html => {
    if (node.type !== 'html') return false;
    //When will this happen?
    return node.value.trim().startsWith('<img');
  },
  visitNode({ mdastNode, lexicalParent }) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = mdastNode.value;
    const img = wrapper.querySelector('img');

    if (!img) {
      throw new Error('Invalid HTML image');
    }

    const src = img.src;
    const altText = img.alt;
    const title = img.title;
    const width = img.width;
    const height = img.height;
    const id = img.id;

    const rest = Array.from(img.attributes)
      .filter(
        (attr) =>
          !['src', 'alt', 'title', 'width', 'height', 'id'].includes(attr.name),
      )
      .map((attr) => ({
        type: 'mdxJsxAttribute' as const,
        name: dataAttrToNameMap[attr.name] ?? attr.name,
        value: attr.value,
      }));

    const image = $createImageNode({
      src: src || '',
      altText,
      title,
      width,
      height,
      id,
      rest,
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

function getAttributeValue(
  node: MdxJsxTextElement | MdxJsxFlowElement,
  attributeName: string,
) {
  const attribute = node.attributes.find(
    (a) => a.type === 'mdxJsxAttribute' && a.name === attributeName,
  );
  if (!attribute) {
    return undefined;
  }
  return attribute.value as string | undefined;
}

type JsxElement = MdxJsxTextElement | MdxJsxFlowElement;

const isJsxElement = (node: Mdast.Nodes): node is JsxElement =>
  node.type === 'mdxJsxTextElement' || node.type === 'mdxJsxFlowElement';

/**
 * Moves a link that spans several lines into the blocks it contains, because a
 * link node can hold only inline content. Blocks without inline content, such
 * as code, are kept without the link.
 */
const moveLinkIntoBlock = (
  link: JsxElement,
  block: Mdast.Nodes,
): Mdast.Nodes => {
  const wrap = (children: Mdast.Nodes[]) =>
    ({ ...link, type: 'mdxJsxTextElement', children }) as MdxJsxTextElement;

  if (
    block.type === 'paragraph' ||
    block.type === 'heading' ||
    block.type === 'tableCell'
  ) {
    return { ...block, children: [wrap(block.children)] };
  }
  if (
    isJsxElement(block) &&
    ['img', 'video', 'audio'].includes(block.name ?? '')
  ) {
    return { type: 'paragraph', children: [wrap([block])] };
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
    const children = mdastNode.children.map((child) =>
      moveLinkIntoBlock(mdastNode, child),
    );
    actions.visitChildren(
      { ...mdastNode, children } as MdxJsxFlowElement,
      lexicalParent,
    );
  } else {
    const link = $createLinkNode(href, {
      title: typeof title === 'string' ? title : undefined,
    });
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
 * Imports a link without the elements that the editor cannot import, such as an
 * inline svg, because their error would stop the whole slide from being edited
 * and saved. The link is left out when nothing else is in it.
 */
const $importSupportedLink = (params: JsxVisitParams) => {
  const { mdastNode, actions } = params;
  const parent = params.lexicalParent as ElementNode;
  const size = parent.getChildrenSize();
  const $undo = () => parent.splice(size, parent.getChildrenSize() - size, []);

  if ($canImport(() => $importLink(params))) {
    return;
  }
  $undo();

  const children = $removeUnsupported(mdastNode.children, actions);
  const link = { ...mdastNode, children } as JsxElement;
  if (
    !children.every(isBlank) &&
    !$canImport(() => $importLink({ ...params, mdastNode: link }))
  ) {
    $undo();
  }
};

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
        typeof getAttributeValue(mdastNode, 'title') === 'string'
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
      width: width ? parseInt(width, 10) : undefined,
      height: height ? parseInt(height, 10) : undefined,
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

// [![alt](src)](href)
// <a href="http://www.google.com"><img width="282" height="347" alt="puppy" src="./Assets/Images/scenario_designer.png"/></a>
//      but does not test true
export const MdastLinkImageVisitor: MdastImportVisitor<Mdast.Link> = {
  testNode: (node) => {
    return (
      node.type === 'link' &&
      node.children.length === 1 &&
      node.children[0].type === 'image'
    );
  },
  visitNode({ mdastNode, lexicalParent, actions }) {
    const image = mdastNode.children[0] as Mdast.Image;
    const imageNode = $createImageNode({
      src: image.url,
      altText: image.alt ?? '',
      title: image.title ?? '',
      href: mdastNode.url,
      // Note: Markdown linked images don't have data-image-id, they'll get a new GUID
    });

    if (lexicalParent.getType() === 'root') {
      const paragraph = $createParagraphNode();
      paragraph.append(imageNode);
      (lexicalParent as RootNode).append(paragraph);
    } else {
      (lexicalParent as RootNode).append(imageNode);
    }
  },
};

// Add this for complex linked images: <a href="..."><img ... /></a>
export const MdastHtmlLinkedImageVisitor: MdastImportVisitor<Mdast.Html> = {
  testNode: (node: Mdast.Nodes): node is Mdast.Html => {
    if (node.type !== 'html') return false;
    const value = node.value.trim();
    return value.startsWith('<a') && value.includes('<img');
  },
  visitNode({ mdastNode, lexicalParent }) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = mdastNode.value;

    const a = wrapper.querySelector('a');
    if (!a) return;

    const img = a.querySelector('img');
    if (!img) return;

    const href = a.getAttribute('href') ?? '';
    const src = img.src;
    const altText = img.alt ?? '';
    const title = img.title ?? '';
    const width = img.width || undefined;
    const height = img.height || undefined;
    const id = img.getAttribute('id') || undefined; 

    // Collect other img attributes as 'rest' (excluding data-image-id)
    const rest = Array.from(img.attributes)
      .filter(
        (attr) =>
          !['src', 'alt', 'title', 'width', 'height', 'id'].includes(
            attr.name,
          ),
      )
      .map((attr) => ({
        type: 'mdxJsxAttribute' as const,
        name: attr.name,
        value: attr.value,
      }));

    const imageNode = $createImageNode({
      src: src || '',
      altText,
      title,
      width,
      height,
      rest,
      href,
      id, // ✅ Pass id to preserve GUID
    });

    if (lexicalParent.getType() === 'root') {
      const paragraph = $createParagraphNode();
      paragraph.append(imageNode);
      (lexicalParent as RootNode).append(paragraph);
    } else {
      (lexicalParent as RootNode).append(imageNode);
    }
  },
};
