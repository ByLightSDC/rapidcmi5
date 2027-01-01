import { memo } from 'react';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import { chatLayout } from '@rapid-cmi5/ui';
import type { Element, Root } from 'hast';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ErrorBoundary } from '../../design-tools/rapidcmi5_mdx/editors/ErrorBoundary';
import { isNestedTooDeeply } from './nesting';

const outsideLink = /^(?:https?|mailto):/i;

const heading: Components['h1'] = ({ children }) => (
  <p>
    <strong>{children}</strong>
  </p>
);

// The text comes from an assistant that has read a course, so it can hold
// anything. HTML stays text, and no picture is loaded, because its address could
// carry a text away.
const components: Components = {
  a: ({ href, children }) =>
    href && outsideLink.test(href) ? (
      <Link href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </Link>
    ) : (
      children
    ),
  img: ({ alt }) => alt,
  input: ({ checked }) => (checked ? '☑' : '☐'),
  h1: heading,
  h2: heading,
  h3: heading,
  h4: heading,
  h5: heading,
  h6: heading,
};

const wordStart = /(?<=\s)(?=\S)/;

/** Puts each word in an element of its own, so that only a new one appears softly. */
function splitWords(node: Root | Element) {
  node.children = node.children.flatMap((child): Element['children'] => {
    if (child.type === 'element') {
      if (child.tagName !== 'pre') splitWords(child);
      return [child];
    }
    // Neither of these two belongs to a text.
    if (child.type === 'doctype' || child.type === 'mdxjsEsm') return [];
    if (child.type !== 'text' || !child.value.trim()) return [child];
    return child.value.split(wordStart).map((value) => ({
      type: 'element',
      tagName: 'span',
      properties: {},
      children: [{ type: 'text', value }],
    }));
  });
}
const arrivingWords = [() => splitWords];
const remarkPlugins = [remarkGfm];

/** The answer of an assistant as formatted text. */
export const AnswerText = memo(function AnswerText({
  text,
  isArriving,
}: {
  text: string;
  isArriving: boolean;
}) {
  const plain = <Box sx={chatLayout.plain}>{text}</Box>;
  if (isNestedTooDeeply(text)) return plain;
  return (
    // Without it, a fault in an answer would take the whole editor away.
    <ErrorBoundary fallback={plain}>
      <Box sx={isArriving ? chatLayout.arriving : undefined}>
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          rehypePlugins={isArriving ? arrivingWords : undefined}
          components={components}
        >
          {text}
        </ReactMarkdown>
      </Box>
    </ErrorBoundary>
  );
});
