import { $isDirectiveNode, $isCodeBlockNode } from '@mdxeditor/editor';
import { AdmonitionTypes } from '@rapid-cmi5/cmi5-build-common';
import { $isParagraphNode, type LexicalNode } from 'lexical';
import {
  Clapperboard,
  CodeXml,
  Columns2,
  Flag,
  Image,
  ListChecks,
  ListOrdered,
  MessageSquareQuote,
  Network,
  Quote,
  Rows3,
  SquareCode,
  Table2,
  Terminal,
  TextAlignStart,
  Video,
  Paperclip,
  LayoutPanelTop,
  type LucideIcon,
  PanelsTopLeft,
  Type,
} from 'lucide-react';

export interface Block {
  key: string;
  name: string;
  label: string;
  Icon?: LucideIcon;
}

const blockTypes: Record<string, [string, LucideIcon]> = {
  'toc-heading': ['Heading', Type],
  heading: ['Heading', Type],
  anim: ['Animation', Clapperboard],
  tabs: ['Tabs', PanelsTopLeft],
  accordion: ['Accordion', Rows3],
  steps: ['Guided steps', ListOrdered],
  gridContainer: ['Columns', Columns2],
  quotes: ['Quote', Quote],
  statements: ['Statement', TextAlignStart],
  codeblock: ['Code', SquareCode],
  mermaid: ['Diagram', Network],
  codeRunner: ['Code Runner', CodeXml],
  ctf: ['Capture the flag', Flag],
  quiz: ['Quiz', ListChecks],
  scenario: ['Lab', Terminal],
  consoles: ['Consoles', Terminal],
  table: ['Table', Table2],
  image: ['Image', Image],
  youtube: ['YouTube', Video],
  download: ['Download', Paperclip],
  layoutBox: ['Layout Box', LayoutPanelTop],
  video: ['Video', Video],
  downloadFiles: ['Files', Paperclip],
};

function blockType(type: string, directive: boolean): [string, LucideIcon?] {
  const label =
    type.charAt(0).toUpperCase() +
    type
      .slice(1)
      .replace(/([A-Z])/g, ' $1')
      .toLowerCase();
  if (directive && AdmonitionTypes.includes(type))
    return [`Callout · ${label}`, MessageSquareQuote];
  return blockTypes[type] ?? [label, directive ? LayoutPanelTop : undefined];
}

export function describeBlock(node: LexicalNode): Block {
  const directive = $isDirectiveNode(node);
  const type = directive
    ? node.getMdastNode().name
    : $isCodeBlockNode(node) && node.getLanguage() === 'mermaid'
      ? 'mermaid'
      : node.getType();
  const onlyChild =
    $isParagraphNode(node) && node.getChildrenSize() === 1
      ? node.getFirstChild()?.getType()
      : undefined;
  const media =
    onlyChild && ['image', 'video', 'audio'].includes(onlyChild)
      ? onlyChild
      : undefined;
  const [name, Icon] = blockType(media ?? type, directive);
  const label = Icon === Type ? node.getTextContent().trim() : name;
  return { key: node.getKey(), name, label, Icon };
}
