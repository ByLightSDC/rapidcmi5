import { Alert, AlertTitle, Box } from '@mui/material';
import {
  AdmonitionTypeEnum,
  ActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import {
  defaultBlockStyle,
  fontPresets,
  getMermaidAlign,
  getAdmonitionColor,
  getAdmonitionIcon,
  statementFontPresets,
  tableClass,
  type MermaidAlign,
} from '@rapid-cmi5/ui';
import type { Element, Root as HtmlRoot } from 'hast';
import type { ImageReference, Root } from 'mdast';
import type { Directives } from 'mdast-util-directive';
import { Children, isValidElement, type ReactNode } from 'react';
import type { Components } from 'react-markdown';
import type { Plugin } from 'unified';
import { activityCard } from './ActivityCard';
import { ComparedDiagram } from './ComparedDiagram';
import { setFacts, type NodeFacts } from './nodeFacts';
import { quietSpaces, withEdits, type SourceEdit } from './quietSpaces';
import type { ReadFile, SlideVersion } from './useComparison';
import { SlidePicture } from './SlidePicture';

const passive = new Set(
  'p h1 h2 h3 h4 h5 h6 hr br ul ol li blockquote pre code kbd strong em b i u del s sub sup mark span div table caption thead tbody tfoot tr th td colgroup col section'.split(
    ' ',
  ),
);

const isVoid =
  /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
// A comment, a declaration, an end tag, a tag, or everything after a tag that has no end.
const tags =
  /<!--[\s\S]*?(?:-->|$)|<[!?/][^>]*>|<([a-z][\w-]*)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^"'>])*)>|<[a-z][\s\S]*$/gi;

const endTag = /^<\/[a-z][\w-]*\s*>$/i;
const attributes = /[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=`]+))?/g;

/**
 * Gives an empty element that the editor has closed in its first tag an end of its
 * own. In HTML it would stay open, and a frame would take the text after it.
 */
const closeEmpty = (html: string) =>
  html.replace(tags, (tag, name?: string, inner = '') =>
    name && inner.endsWith('/') && !isVoid.test(name)
      ? `<${name}${inner.slice(0, -1)}></${name}>`
      : tag,
  );

function presetOf(value?: string | null) {
  return value === '2' || value === '3' || value === '4' ? value : '1';
}

type Block = (children: ReactNode) => ReactNode;

const calloutOf = (name: string) =>
  Object.values(AdmonitionTypeEnum).find((type) => type === name);

const titled = [
  'imageLabel',
  'imageText',
  'stepContent',
  'accordionContent',
  'tabContent',
];

const capital = (word: string) =>
  word.slice(0, 1).toUpperCase() + word.slice(1);

/** The text and the settings of a block that can be seen on the slide, and the other ones. */
function settingsOf(
  { name, attributes }: Directives,
  writeOut: (text: string) => string,
): {
  text?: string;
  facts?: NodeFacts;
  settings?: Record<string, string>;
  hidden: Record<string, string | null | undefined>;
} {
  const { title, author, avatar, preset, ...others } = attributes ?? {};
  const callout = calloutOf(name);
  if (callout)
    return {
      text: title || capital(name),
      facts: { label: 'Title', isDefault: !title },
      settings: { Type: capital(name) },
      hidden: { author, avatar, preset, ...others },
    };
  if (titled.includes(name))
    return {
      text: title ?? '',
      facts: { label: 'Title' },
      hidden: { name, author, avatar, preset, ...others },
    };
  if (name === 'quoteContent')
    return {
      text: author ?? '',
      facts: { label: 'Author' },
      settings: { Picture: writeOut(avatar || 'none') },
      hidden: { name, title, preset, ...others },
    };
  if (name === 'statements' || name === 'quotes')
    return {
      settings: { Style: presetOf(preset) },
      hidden: { name, title, author, avatar, ...others },
    };
  return { hidden: { name, ...attributes } };
}

/** Takes the text of a block that is drawn apart from its content. */
function splitText(children: ReactNode) {
  const [text, ...content] = Children.toArray(children);
  const isEmpty =
    !isValidElement<{ children?: ReactNode }>(text) ||
    !Children.toArray(text.props.children).length;
  return { text: isEmpty ? undefined : text, content };
}

function blockFor(
  node: Directives,
  source: string,
  picture: (src: string, alt: string, width?: number) => ReactNode,
  writeOut: (text: string) => string,
): Block | null {
  const { name, attributes } = node;
  const preset = presetOf(attributes?.preset);
  const callout = calloutOf(name);
  if (callout) {
    const color = getAdmonitionColor(callout);
    return (children) => {
      const { text, content } = splitText(children);
      return (
        <Alert
          role="note"
          variant="outlined"
          icon={getAdmonitionIcon(callout)}
          severity={color === 'inherit' ? 'info' : color}
          sx={{ my: 1 }}
        >
          <AlertTitle>{text}</AlertTitle>
          {content}
        </Alert>
      );
    };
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
      const card = activityCard(name, json, writeOut);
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
      return (children) => {
        const { text, content } = splitText(children);
        return (
          <blockquote>
            {content}
            {attributes?.avatar && picture(attributes.avatar, '', 48)}
            <footer>{text}</footer>
          </blockquote>
        );
      };
    case 'imageLabel':
    case 'imageText':
    case 'stepContent':
    case 'accordionContent':
    case 'tabContent':
      return (children) => {
        const { text, content } = splitText(children);
        return (
          <Box
            sx={{
              my: 1,
              p: 1.5,
              border: 1,
              borderRadius: 1,
              borderColor: 'divider',
            }}
          >
            {text && <strong>{text}</strong>}
            {content}
          </Box>
        );
      };
    case 'youtube':
      return () => <>YouTube · {writeOut(attributes?.id ?? '')}</>;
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

/** A part of the slide text that the drawing does not show. */
export interface HiddenPart {
  kind: 'link' | 'comment' | 'picture' | 'code' | 'size' | 'block' | 'html';
  value: string;
  /** What it belongs to, such as the words of a link. They move together. */
  name?: string;
  /** The words around it in each block, line and sentence that holds it. */
  near: () => string[];
  /** Where its block starts, when the parser knows it. */
  at?: number;
  /** Whether it can hold nothing that an author has to know of in a new block. */
  isOrdinary: boolean;
  background?: string;
}

interface Placed {
  position?: { start: { offset?: number }; end: { offset?: number } };
}
/** The words around the last one of some nodes, each of which holds the next one. */
function wordsAround(nodes: readonly Placed[], source: string, name = '') {
  const place = nodes[nodes.length - 1]?.position;
  return nodes.slice(0, -1).flatMap(({ position }, i) => {
    const before = source.slice(position?.start.offset, place?.start.offset),
      after = source.slice(place?.end.offset, position?.end.offset);
    const sentence = [
      before.replace(/^.*[.!?]\s+/s, ''),
      name,
      after.replace(/([.!?])\s.*$/s, '$1'),
    ].join(wordEnd);
    // The outermost block is the one that is being compared.
    return i ? [[before, name, after].join(wordEnd), sentence] : [sentence];
  });
}

/** One word or number, such as an id or a width. It is no text, address or style. */
const isWord = (value: unknown) =>
  value == null ||
  typeof value === 'boolean' ||
  /^(?:#?[\w-]{0,80}|[\d.]+%?)$/.test(String(value));

const isNumber = (value: unknown) => /^\d[\d.]*%?$/.test(String(value));

/** Whether the editor gives every block of a kind this value, so that no author chose it. */
const isFromEditor = (name: string, value: unknown) =>
  name === 'style'
    ? value === defaultBlockStyle
    : name === 'className'
      ? String(value) === tableClass
      : name === 'target'
        ? value === '_blank'
        : ['id', 'dataAudioId', 'dataVideoId'].includes(name) && isWord(value);

/** Whether the settings of a block directive can hold nothing that an author has to know of. */
const areOrdinary = (settings: object) =>
  Object.entries(settings).every(
    ([name, value]) => isWord(value) || isFromEditor(name, value),
  );

/** The kind of a file, such as text/plain. An upload writes it beside the name. */
const fileType = /^[\w.+-]+\/[\w.+-]+$/;

/** Names of an activity card's settings that the card shows. */
const shownInCards = new Set(
  'title passingScore question feedback text correct option response correctAnswer description student evaluator name'.split(
    ' ',
  ),
);

/** All words that a card shows. */
function textIn(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) =>
      isValidElement<{ children?: ReactNode }>(child)
        ? textIn(child.props.children)
        : String(child),
    )
    .join('\n');
}

/** The settings of an activity that its card does not show. */
function hiddenInCard(source: string, card: ReactNode) {
  const shown = textIn(card);
  let isOrdinary = true;
  try {
    const value = JSON.stringify(
      JSON.parse(source, (name, value: unknown) => {
        if (
          !isWord(name) ||
          (typeof value !== 'object' &&
            !isWord(value) &&
            !(name === 'type' && fileType.test(String(value))) &&
            !shown.includes(String(value)))
        )
          isOrdinary = false;
        return value;
      }),
      (key, value: unknown) =>
        shownInCards.has(key) ||
        // An ungraded question says so, and an exact answer is the usual one.
        (key === 'grading' && (value === 'none' || value === 'exact'))
          ? undefined
          : value,
    );
    return { value, isOrdinary };
  } catch {
    return { value: source, isOrdinary: false };
  }
}

/** What the drawing of an element leaves out of its tag and of its content. */
function hiddenInElement(element: Element) {
  const { tagName, properties } = element;
  const { style, ...others } = properties;
  const isColour =
    (tagName === 'span' || tagName === 'mark') && colourOf(style);
  const hidden: Record<string, unknown> = isColour
    ? others
    : { ...others, style };
  const shown = shownProperties[tagName] ?? [];
  for (const name of shown) delete hidden[name];
  // The name of a recording or a page stands in place of its content.
  if (
    ['audio', 'video', 'iframe'].includes(tagName) &&
    element.children.some(
      (child) => child.type !== 'text' || child.value.trim(),
    )
  )
    hidden.content = element.children.map((child) =>
      child.type === 'element'
        ? [child.tagName, child.properties]
        : child.type === 'text'
          ? child.value
          : child.type,
    );
  return Object.fromEntries(
    Object.entries(hidden).filter(([, value]) => value !== undefined),
  );
}

/** The words of an element, and the addresses of its pictures. */
const nameOf = ({ properties, children }: Element): string =>
  String(properties.src ?? '') +
  children
    .map((child) =>
      child.type === 'text'
        ? child.value
        : child.type === 'element'
          ? nameOf(child)
          : '',
    )
    .join('')
    .replace(/\s+/g, ' ');

const media = ['title', 'src', 'dataCaptionSrc', 'dataCaptionText', 'controls'];
/** What the drawing shows of a tag, or what a line of its own tells of. */
const shownProperties: Record<string, string[]> = {
  a: ['href'],
  audio: media,
  iframe: media,
  img: ['src', 'alt', 'title', 'width'],
  input: ['type', 'checked', 'disabled'],
  ol: ['start'],
  td: ['align'],
  th: ['align'],
  video: media,
};

const colourOf = (style: unknown) =>
  typeof style === 'string'
    ? /^(color|background-color):\s*(#[0-9a-f]{6});?$/i.exec(style.trim())
    : null;

// Separates two words that have no space between them. No slide text holds this character.
const wordEnd = '\0';

// A tag of these shows all that it does, when it has no more than a text colour.
const shownTag =
  /^<\/?(?:b|br|code|del|em|i|kbd|mark|s|span|strong|sub|sup|u)(?: style="(?:color|background-color): ?#[\da-f]{6};?")? ?\/?>$/i;

// The parts of a table as the editor writes them. They only draw the table.
const tablePart = new RegExp(
  `^</?(?:table|thead|tbody|tfoot|tr|th|td)(?: class="${tableClass}")?(?: align="(?:left|center|right)")?>$`,
);
/** Leaves out a tag that the drawing shows in another way. A cell has its own line. */
const plainTag = (tag: string) =>
  tablePart.test(tag)
    ? '\n'
    : /^<\/?a\b/i.test(tag) || shownTag.test(tag)
      ? wordEnd
      : tag;

// Each Markdown render owns its block renderers. Only selected properties survive HTML parsing.
export function slideMarkdown(
  slide: SlideVersion,
  readFile: ReadFile,
  /** Writes out the characters that nobody sees, in what is drawn and compared. */
  writeOut = (text: string) => text,
) {
  const picture = (src: string, alt: string, width?: number) => (
    <SlidePicture {...{ slide, readFile, src, alt, width, writeOut }} />
  );
  const sources: {
    source: string;
    /** The source without the signs of what the slide shows in another way. */
    plain?: string;
    start?: number;
    end?: number;
  }[] = [];
  const quizzes = new Map<number, ReactNode>();
  const cards = new Map<number, ReactNode>();
  const blocks = new Map<number, Block>();
  const diagrams = new Map<number, { code: string; align: MermaidAlign }>();
  let quiet = (start: number, end: number) => slide.text.slice(start, end);
  let plain = quiet;
  let quietText: string | undefined;
  const hidden: HiddenPart[] = [];
  const facts = new Map<number, NodeFacts & { text?: string }>();
  /** The HTML of the author, apart from the elements that Markdown makes. */
  const html: { start: number; value: string; top?: number }[] = [];
  let unsupported = false;
  const directives: Plugin<[], Root> = () => (tree, file) => {
    const source = String(file);
    const addresses = new Map<string, string>();
    const references: ImageReference[] = [];
    const markers: SourceEdit[] = [];
    function walk(
      node: Root | Root['children'][number],
      around: Root['children'] = [],
    ) {
      const top = around[0]?.position?.start.offset;
      const start = node.position?.start.offset ?? 0,
        end = node.position?.end.offset ?? 0;
      const hide = (
        kind: HiddenPart['kind'],
        value: string,
        isOrdinary = false,
        name?: string,
        background?: string,
      ) =>
        hidden.push({
          kind,
          value,
          isOrdinary,
          background,
          name,
          near: () => wordsAround(around, source, name),
          at: top,
        });
      const write = (text: string) => markers.push({ start, end, text });
      /** Leaves out the signs around the content. */
      const unwrap = (children: Root['children']) => {
        const first = children[0]?.position?.start.offset ?? end,
          last = children[children.length - 1]?.position?.end.offset ?? end;
        markers.push(
          { start, end: first, text: wordEnd },
          { start: last, end, text: wordEnd },
        );
      };
      // The parser encodes a picture address, but files are named as the author wrote it.
      if (node.type === 'image') {
        node.data = { hProperties: { src: node.url } };
      }
      if (node.type === 'imageReference') references.push(node);
      if (node.type === 'link' || node.type === 'definition') {
        const name =
          node.type === 'definition'
            ? node.identifier
            : source.slice(
                node.children[0]?.position?.start.offset ?? end,
                node.children[node.children.length - 1]?.position?.end.offset ??
                  end,
              );
        hide('link', node.url, false, name);
        if (node.title) hide('block', node.title, false, node.url);
      }
      if (node.type === 'image') write(' ' + node.url + ' ');
      if (node.type === 'html') {
        const { value } = node;
        if (/^\s*<!--/.test(value)) write('');
        else if (/^<img\b/i.test(value)) {
          const address = /\ssrc=(["'])(.*?)\1/is.exec(value)?.[2];
          write(' ' + (address ?? '') + ' ');
        } else write(value.replace(tags, plainTag));
      }
      if (
        node.type === 'strong' ||
        node.type === 'emphasis' ||
        node.type === 'delete' ||
        node.type === 'link'
      )
        unwrap(node.children);
      if (node.type === 'inlineCode') write(wordEnd + node.value + wordEnd);
      if (node.type === 'break')
        write(source.slice(start, end).includes('\n') ? '\n' : '');
      if (node.type === 'listItem' && typeof node.checked === 'boolean') {
        const line = source.slice(
          start,
          node.children[0]?.position?.start.offset,
        );
        const box = line.indexOf('[');
        markers.push({
          start: start + box,
          end: start + box + 3,
          text: node.checked ? '☑' : '☐',
        });
      }
      if (node.type === 'table') {
        // One line for each cell, without the signs that draw the table.
        let from = start;
        for (const cell of node.children.flatMap((row) => row.children)) {
          const first = cell.children[0]?.position?.start.offset,
            last =
              cell.children[cell.children.length - 1]?.position?.end.offset;
          if (first === undefined || last === undefined) continue;
          markers.push({ start: from, end: first, text: '\n' });
          from = last;
        }
        markers.push({ start: from, end, text: '\n' });
      }
      if (node.type === 'code') {
        const isDiagram = node.lang === 'mermaid';
        const meta = isDiagram
          ? node.meta?.replace(/\balign=\S+/, '').trim()
          : node.meta;
        hide('code', node.lang ?? '', true, node.value);
        if (meta) hide('block', meta, false, node.value);
        if (isDiagram) {
          write(node.value);
          facts.set(start, {
            settings: { Alignment: getMermaidAlign(node.meta) },
          });
        }
      }
      if (node.type === 'definition' && !addresses.has(node.identifier)) {
        addresses.set(node.identifier, node.url);
      }
      if (node.type === 'code' && node.lang === 'mermaid') {
        diagrams.set(node.position?.start.offset ?? -1, {
          code: writeOut(node.value),
          align: getMermaidAlign(node.meta),
        });
      }
      if (node.type === 'textDirective') {
        node.data = { hName: 'span' };
        const isEffect =
          ['anim', 'fx'].includes(node.name) && !!node.children.length;
        if (isEffect) {
          const values = Object.values(node.attributes ?? {});
          hide(
            'block',
            JSON.stringify([node.name, node.attributes]),
            values.every(isWord),
          );
        } else {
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
        const isActivity = ActivityType.includes(node.name);
        const block = blockFor(node, source, picture, writeOut);
        const known = settingsOf(node, writeOut);
        if (isActivity) {
          const [body] = node.children;
          const isCode = body?.type === 'code';
          const card = hiddenInCard(
            isCode
              ? body.value
              : source.slice(
                  body?.position?.start.offset,
                  body?.position?.end.offset,
                ),
            block?.(null),
          );
          const others = { ...node.attributes, meta: isCode && body.meta };
          hide(
            'block',
            card.value + JSON.stringify(others),
            card.isOrdinary && Object.values(others).every(isWord),
          );
        } else if (node.name === 'youtube')
          // The card shows which video it is.
          hide(
            'block',
            source.slice(start, end).replaceAll(node.attributes?.id || ' ', ''),
            !node.children.length &&
              Object.values(node.attributes ?? {}).every(isWord),
          );
        else {
          hide(
            'block',
            JSON.stringify(known.hidden),
            areOrdinary(known.hidden),
            (known.text ?? '') + source.slice(source.indexOf('\n', start), end),
            known.hidden.backgroundColor ?? undefined,
          );
          // The first line becomes the text that is drawn of it, and the last one goes.
          const line = source.indexOf('\n', start);
          markers.push({
            start,
            end: line < 0 ? end : Math.min(line, end),
            text: known.text ?? '',
          });
          const last = source.lastIndexOf('\n', end - 1);
          if (last > start && /^\s*:+\s*$/.test(source.slice(last, end)))
            markers.push({ start: last, end, text: '' });
          facts.set(start, {
            ...known.facts,
            settings: known.settings,
            text: known.text,
          });
        }
        if (offset === undefined || !block) {
          unsupported = true;
          return;
        }
        blocks.set(offset, block);
        if (node.name === 'quiz' || node.name === 'ctf')
          quizzes.set(offset, block(null));
        // A card draws none of its content, so a comparison gets its source as one piece.
        if (node.name === 'youtube' || isActivity) {
          node.data = {
            hName: 'article',
            hChildren: [text(source.slice(offset, node.position?.end.offset))],
          };
          return;
        }
        node.data = { hName: 'div' };
      }
      if (node.type === 'html') {
        node.value = closeEmpty(node.value);
        html.push({ start, value: node.value, top });
      }
      if ('children' in node)
        for (const child of node.children) walk(child, [...around, child]);
    }
    const spaces = quietSpaces(tree, source);
    quiet = withEdits(source, spaces);
    quietText = quiet(0, source.length);
    walk(tree);
    plain = withEdits(source, [...spaces, ...markers]);
    for (const node of references) {
      const src = addresses.get(node.identifier);
      if (src !== undefined) node.data = { hProperties: { src } };
    }
  };

  const passiveOnly: Plugin<[], HtmlRoot> = () => (tree, file) => {
    const source = String(file);
    /** A picture that stands alone shows its size as a setting of its own. */
    function cleanPicture(
      node: Element,
      parent: Element | HtmlRoot,
      around: HtmlRoot['children'],
    ) {
      const { width, alt, title, src } = node.properties;
      const at = around[0].position?.start?.offset;
      const near = () => wordsAround(around, source, String(src));
      hidden.push({
        kind: 'picture',
        name: String(src),
        value: JSON.stringify([alt, title]),
        near,
        at,
        isOrdinary: !alt && !title,
      });
      const settings = { Size: width ? String(width) : 'automatic' };
      const isAlone =
        parent.type === 'root' ||
        (parent.children.length === 1 &&
          ['p', 'div', 'li', 'td', 'th'].includes(parent.tagName));
      if (isAlone) return setFacts(node, { settings });
      hidden.push({
        kind: 'size',
        name: String(src),
        value: settings.Size,
        near,
        at,
        isOrdinary: true,
      });
    }
    /**
     * Keeps each tag that the parser dropped or read in part, such as one with two
     * styles. The editor can read it in another way.
     */
    function keepUnread() {
      const read = new Map<number, HtmlRoot['children'][number]>();
      const collect = (node: HtmlRoot['children'][number]) => {
        const at = node.position?.start?.offset;
        if (at !== undefined && node.type !== 'text') read.set(at, node);
        if (node.type === 'element') node.children.forEach(collect);
      };
      tree.children.forEach(collect);
      for (const { start, value, top } of html)
        for (const { 0: tag, 1: name, 2: inner = '', index } of value.matchAll(
          tags,
        )) {
          const node = read.get(start + index);
          const isRead = name
            ? node?.type === 'element' &&
              node.tagName === name.toLowerCase() &&
              Object.keys(node.properties).length ===
                (inner.match(attributes) ?? []).length
            : endTag.test(tag) || node?.type === 'comment';
          if (!isRead)
            hidden.push({
              kind: 'html',
              value: tag,
              near: () => [],
              at: top,
              isOrdinary: false,
            });
        }
    }
    /** Keeps what the author wrote in HTML and the drawing leaves out. */
    function keepHidden(node: Element, around: HtmlRoot['children']) {
      const at = around[0].position?.start?.offset;
      const start = node.position?.start?.offset;
      if (
        start === undefined ||
        !html.some(
          (part) =>
            part.start <= start && start < part.start + part.value.length,
        )
      )
        return;
      const name = nameOf(node);
      const near = () => wordsAround(around, source, name);
      if (node.tagName === 'a' && node.properties.href)
        hidden.push({
          kind: 'link',
          value: String(node.properties.href),
          name,
          near,
          at,
          isOrdinary: false,
        });
      const others = hiddenInElement(node);
      hidden.push({
        kind: 'block',
        value: node.tagName + JSON.stringify(others),
        name,
        near,
        at,
        isOrdinary: Object.entries(others).every(
          ([name, value]) => isNumber(value) || isFromEditor(name, value),
        ),
      });
    }
    function clean(
      node: HtmlRoot['children'][number],
      parent: Element | HtmlRoot,
      outer: HtmlRoot['children'] = [],
    ) {
      const around = [...outer, node];
      if (node.type === 'comment')
        hidden.push({
          kind: 'comment',
          value: node.value,
          near: () => wordsAround(around, source),
          at: around[0].position?.start?.offset,
          isOrdinary: false,
        });
      if (node.type !== 'element') return;
      keepHidden(node, around);
      const { tagName, properties: props } = node;
      const offset = node.position?.start.offset ?? -1;
      const known = facts.get(offset);
      if (known && (tagName === 'div' || tagName === 'pre'))
        setFacts(node, { settings: known.settings });
      if (tagName === 'img') cleanPicture(node, parent, around);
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
          const color = colourOf(props.style);
          if (color) node.properties.style = color[1] + ': ' + color[2];
          break;
        }
        case 'pre': {
          const diagram = diagrams.get(offset);
          if (!diagram) break;
          node.tagName = 'figure';
          node.children = [text(diagram.code)];
          break;
        }
        case 'td':
        case 'th':
          if (['left', 'center', 'right'].includes(String(props.align)))
            node.properties.align = props.align;
          break;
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
          node.properties.className = ['slide-link'];
          // The address shows on hover, and a change of it is named above the slide.
          if (typeof props.href === 'string')
            node.properties.title = writeOut(props.href);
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
          if (!blocks.has(offset)) unsupported = true;
          break;
        default:
          if (!passive.has(tagName)) unsupported = true;
      }
      for (const child of node.children) clean(child, node, around);
      if (tagName === 'div' && known?.label) {
        const drawn: Element = {
          type: 'element',
          tagName: 'header',
          properties: {},
          children: known.text ? [text(known.text)] : [],
        };
        setFacts(drawn, { label: known.label, isDefault: known.isDefault });
        node.children.unshift(drawn);
      }
    }
    function writeText(node: Element | HtmlRoot) {
      for (const child of node.children) {
        if (child.type === 'text') child.value = writeOut(child.value);
        else if (child.type === 'element') writeText(child);
      }
    }
    keepUnread();
    for (const child of tree.children) clean(child, tree);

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
    writeText(tree);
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
              ? writeOut(quiet(start, end))
              : writeOut(slide.text),
          plain:
            start !== undefined && end !== undefined
              ? plain(start, end).split(wordEnd).map(writeOut).join(wordEnd)
              : undefined,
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
    header({ children }) {
      return <>{children}</>;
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
    hidden,
    /** The slide without spaces that change nothing, once it has been drawn. */
    getQuietText: () => (unsupported ? undefined : quietText),
  };
}
