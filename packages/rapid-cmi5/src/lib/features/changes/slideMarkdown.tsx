import { Alert, AlertTitle, Box } from '@mui/material';
import {
  AdmonitionTypeEnum,
  ActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import {
  fontPresets,
  getMermaidAlign,
  getAdmonitionColor,
  getAdmonitionIcon,
  statementFontPresets,
  type MermaidAlign,
} from '@rapid-cmi5/ui';
import type { Element, Root as HtmlRoot } from 'hast';
import type { ImageReference, Root } from 'mdast';
import type { Directives } from 'mdast-util-directive';
import type { ReactNode } from 'react';
import type { Components } from 'react-markdown';
import type { Plugin } from 'unified';
import { activityCard } from './ActivityCard';
import { ComparedDiagram } from './ComparedDiagram';
import { quietSpaces } from './quietSpaces';
import type { SlideComparisonProps, SlideVersion } from './SlideComparison';
import { SlidePicture } from './SlidePicture';

const passive = new Set(
  'p h1 h2 h3 h4 h5 h6 hr br ul ol li blockquote pre code kbd strong em b i u del s sub sup mark span div table caption thead tbody tfoot tr th td colgroup col section'.split(
    ' ',
  ),
);

function presetOf(value?: string | null) {
  return value === '2' || value === '3' || value === '4' ? value : '1';
}

type Block = (children: ReactNode) => ReactNode;

function blockFor(
  node: Directives,
  source: string,
  picture: (src: string, alt: string, width?: number) => ReactNode,
): Block | null {
  const { name, attributes } = node;
  const title = attributes?.title;
  const preset = presetOf(attributes?.preset);
  const callout = Object.values(AdmonitionTypeEnum).find(
    (type) => type === name,
  );
  if (callout) {
    const color = getAdmonitionColor(callout);
    return (children) => (
      <Alert
        role="note"
        variant="outlined"
        icon={getAdmonitionIcon(callout)}
        severity={color === 'inherit' ? 'info' : color}
        sx={{ my: 1 }}
      >
        <AlertTitle>{title || name}</AlertTitle>
        {children}
      </Alert>
    );
  }
  if (ActivityType.includes(name)) {
    const [body] = node.children;
    if (node.children.length !== 1) return null;
    // Older slides can hold the JSON in an ordinary paragraph.
    const json =
      body.type === 'code'
        ? body.value
        : body.type === 'paragraph' && body.position
          ? source.slice(body.position.start.offset, body.position.end.offset)
          : null;
    if (!json) return null;
    try {
      const card = activityCard(name, json);
      return card && (() => card);
    } catch {
      return null;
    }
  }
  switch (name) {
    case 'gridContainer':
      return (children) => (
        <Box
          sx={{
            display: 'grid',
            gap: 2,
            gridTemplateColumns:
              'repeat(auto-fit, minmax(min(100%, 9rem), 1fr))',
          }}
        >
          {children}
        </Box>
      );
    case 'statements':
    case 'quotes': {
      const style = (name === 'quotes' ? fontPresets : statementFontPresets)[
        preset
      ];
      return (children) => (
        <Box
          sx={{
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            textAlign: style.textAlign === 'left' ? 'left' : 'center',
            lineHeight: style.fontLineHeight,
          }}
        >
          {children}
        </Box>
      );
    }
    case 'quoteContent':
      return (children) => (
        <blockquote>
          {children}
          {attributes?.avatar && picture(attributes.avatar, '', 48)}
          <footer>{attributes?.author}</footer>
        </blockquote>
      );
    case 'imageLabel':
    case 'imageText':
    case 'stepContent':
    case 'accordionContent':
    case 'tabContent':
      return (children) => (
        <Box
          sx={{
            my: 1,
            p: 1.5,
            border: 1,
            borderRadius: 1,
            borderColor: 'divider',
          }}
        >
          {title && <strong>{title}</strong>}
          {children}
        </Box>
      );
    case 'youtube':
      return () => <>YouTube · {attributes?.id}</>;
    case 'tabs':
    case 'accordion':
    case 'grid':
    case 'steps':
    case 'statement':
    case 'layout':
    case 'anim':
      return (children) => <div>{children}</div>;
    default:
      return null;
  }
}

function text(value: string): { type: 'text'; value: string } {
  return { type: 'text', value };
}

// Each Markdown render owns its block renderers. Only selected properties survive HTML parsing.
export function slideMarkdown(
  slide: SlideVersion,
  readFile: SlideComparisonProps['readFile'],
) {
  const picture = (src: string, alt: string, width?: number) => (
    <SlidePicture {...{ slide, readFile, src, alt, width }} />
  );
  const sources: { source: string; start?: number; end?: number }[] = [];
  const quizzes = new Map<number, ReactNode>();
  const cards = new Map<number, ReactNode>();
  const blocks = new Map<number, Block>();
  const diagrams = new Map<number, { code: string; align: MermaidAlign }>();
  let quiet = (start: number, end: number) => slide.text.slice(start, end);
  let quietText: string | undefined;
  let unsupported = false;
  const directives: Plugin<[], Root> = () => (tree, file) => {
    const source = String(file);
    const addresses = new Map<string, string>();
    const references: ImageReference[] = [];
    function walk(node: Root | Root['children'][number]) {
      // The parser encodes a picture address, but files are named as the author wrote it.
      if (node.type === 'image') {
        node.data = { hProperties: { src: node.url } };
      }
      if (node.type === 'imageReference') references.push(node);
      if (node.type === 'definition' && !addresses.has(node.identifier)) {
        addresses.set(node.identifier, node.url);
      }
      if (node.type === 'code' && node.lang === 'mermaid') {
        diagrams.set(node.position?.start.offset ?? -1, {
          code: node.value,
          align: getMermaidAlign(node.meta),
        });
      }
      if (node.type === 'textDirective') {
        node.data = { hName: 'span' };
        if (!['anim', 'fx'].includes(node.name) || !node.children.length) {
          node.children = [
            text(
              source.slice(
                node.position?.start.offset,
                node.position?.end.offset,
              ),
            ),
          ];
        }
      }
      if (node.type === 'containerDirective' || node.type === 'leafDirective') {
        const offset = node.position?.start.offset;
        const block = blockFor(node, source, picture);
        if (offset === undefined || !block) {
          unsupported = true;
          return;
        }
        blocks.set(offset, block);
        if (node.name === 'quiz' || node.name === 'ctf')
          quizzes.set(offset, block(null));
        // A card draws none of its content, so a comparison gets its source as one piece.
        if (node.name === 'youtube' || ActivityType.includes(node.name)) {
          node.data = {
            hName: 'article',
            hChildren: [text(source.slice(offset, node.position?.end.offset))],
          };
          return;
        }
        node.data = { hName: 'div' };
      }
      if ('children' in node) node.children.forEach(walk);
    }
    quiet = quietSpaces(tree, source);
    quietText = quiet(0, source.length);
    walk(tree);
    for (const node of references) {
      const src = addresses.get(node.identifier);
      if (src !== undefined) node.data = { hProperties: { src } };
    }
  };

  const passiveOnly: Plugin<[], HtmlRoot> = () => (tree, file) => {
    function clean(node: Element) {
      const { tagName, properties: props } = node;
      node.properties = {};
      switch (tagName) {
        case 'span':
        case 'mark': {
          if (
            typeof props.lang === 'string' &&
            /^[a-z]{2,8}(?:-[a-z0-9]+)*$/i.test(props.lang)
          ) {
            node.properties.lang = props.lang;
          }
          const color =
            typeof props.style === 'string' &&
            /^(color|background-color):\s*(#[0-9a-f]{6});?$/i.exec(
              props.style.trim(),
            );
          if (color) node.properties.style = color[1] + ': ' + color[2];
          break;
        }
        case 'pre': {
          const diagram = diagrams.get(node.position?.start.offset ?? -1);
          if (!diagram) break;
          node.tagName = 'figure';
          node.children = [text(diagram.code)];
          break;
        }
        case 'ol':
          if (typeof props.start === 'number')
            node.properties.start = props.start;
          break;
        case 'img':
          node.properties = {
            alt: props.alt,
            src: props.src,
            width: props.width,
          };
          break;
        case 'details':
          node.tagName = 'div';
          break;
        case 'summary':
          node.tagName = 'strong';
          break;
        case 'a':
          node.tagName = 'span';
          if (typeof props.href === 'string' && !props.href.startsWith('#')) {
            node.children.push(text(' (' + props.href + ')'));
          }
          break;
        case 'input':
          if (props.type !== 'checkbox') unsupported = true;
          node.tagName = 'span';
          node.children = [text(props.checked ? '☑' : '☐')];
          break;
        case 'audio':
        case 'video':
        case 'iframe':
          node.tagName = 'span';
          node.children = [
            text(
              [
                tagName,
                props.title,
                props.src,
                props.dataCaptionSrc,
                props.dataCaptionText,
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          ];
          break;
        case 'article':
          if (!blocks.has(node.position?.start.offset ?? -1))
            unsupported = true;
          break;
        default:
          if (!passive.has(tagName)) unsupported = true;
      }
      for (const child of node.children) {
        if (child.type === 'element') clean(child);
      }
    }
    for (const child of tree.children) {
      if (child.type === 'element') clean(child);
    }

    if (unsupported) {
      tree.children = [
        {
          type: 'element',
          tagName: 'pre',
          properties: {},
          children: [text(slide.text)],
        },
      ];
    }
    for (const node of tree.children) {
      if (
        node.type === 'element' ||
        (node.type === 'text' && node.value.trim())
      ) {
        const card = quizzes.get(node.position?.start.offset ?? -1);
        if (card && !unsupported) cards.set(sources.length, card);
        const start = node.position?.start.offset;
        const end = node.position?.end.offset;
        sources.push({
          source:
            start !== undefined && end !== undefined
              ? quiet(start, end)
              : slide.text,
          start,
          end,
        });
      }
    }
  };
  const components: Components = {
    article({ node }) {
      const block = blocks.get(node?.position?.start.offset ?? -1);
      return block ? <>{block(null)}</> : null;
    },
    div({ node, children }) {
      const block = blocks.get(node?.position?.start.offset ?? -1);
      return block ? <>{block(children)}</> : <div>{children}</div>;
    },
    figure({ node }) {
      const diagram = diagrams.get(node?.position?.start.offset ?? -1);
      return diagram ? <ComparedDiagram {...diagram} /> : null;
    },
    img({ src, alt, width }) {
      return picture(
        typeof src === 'string' ? src : '',
        alt ?? '',
        Number(width) || undefined,
      );
    },
  };
  return {
    directives,
    passiveOnly,
    components,
    sources,
    cards,
    /** The slide without spaces that change nothing, once it has been drawn. */
    getQuietText: () => (unsupported ? undefined : quietText),
  };
}
