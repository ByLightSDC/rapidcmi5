import { isValidElement, useMemo, useRef } from 'react';
import { styled, useTheme } from '@mui/material/styles';
import Markdown, { type Components, defaultUrlTransform } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { remarkAdmonitions } from './AdmonitionsPlugIn';
import { authorAttributesPlugin } from './authorAttributes';
import { customRemarkPlugin, typedTextPlugin } from './CustomPlugIn';
import { imagePlugin } from './ImagePlugin';
import { linkPlugin } from './LinkPlugin';
import { rehypeLinkColours } from './rehypeLinkColours';
import { customMarkdownParser, isCodeBlock } from './MarkDownParser';
import type { LookupState } from './CollapsibleThing';
import { isSlideAddress, AuContextProps } from '@rapid-cmi5/cmi5-build-common';
import { remarkKeyboardPlugin } from './KeyboardPlugin';
import { questionTags } from './questionTags';
import { markDownSlideStyle } from './styles';
import { activityLayout } from '../../styles/theme/activities';
import { QuizMark } from '../quiz/QuizMark';

const QuestionText = styled('div')(({ theme }) => ({
  '& :where(input, select)': {
    colorScheme: theme.palette.mode,
    accentColor: 'var(--rc-link)',
  },
  '& :where(select, input:not([type]), input[type=text], input[type=number], input[type=date])':
    activityLayout.questionField,
  '& select': { cursor: 'pointer' },
  // The empty lines of the text already keep the paragraphs and the code apart.
  '& > [aria-label="Code block"]': { marginBlock: 0 },
}));

const QuestionInput: Components['input'] = ({ node: _node, ...props }) =>
  !props.style && (props.type === 'checkbox' || props.type === 'radio') ? (
    <QuizMark {...props} />
  ) : (
    <input {...props} />
  );

/** A block of code brings its own frame. */
const QuestionPre: Components['pre'] = ({ node: _node, ...props }) =>
  isValidElement(props.children) &&
  isCodeBlock(props.children.props.children) ? (
    props.children
  ) : (
    <pre {...props} />
  );

export function MarkdownConvertorQuiz({
  markdown,
  auProps,
  className = '',
}: {
  markdown: string;
  auProps?: AuContextProps;
  className?: string;
}) {
  const { activity, palette } = useTheme();
  const lookupState = useRef<LookupState['current']>({ accordions: 0 });
  // New components on each render would close and reopen the blocks of the text.
  const components = useMemo(
    () => ({
      ...customMarkdownParser(auProps, lookupState),
      input: QuestionInput,
      pre: QuestionPre,
    }),
    [auProps],
  );

  return (
    <QuestionText className={`w-full max-w-none text-left ${className}`}>
      {markDownSlideStyle}
      <Markdown
        urlTransform={(url, key, node) => {
          if (key === 'href') return isSlideAddress(url) ? url : undefined;
          if (key === 'src') {
            const media = ['img', 'audio', 'video', 'source', 'track'].includes(
              node.tagName,
            );
            return isSlideAddress(url, media ? 'media' : 'link')
              ? url
              : undefined;
          }
          return defaultUrlTransform(url);
        }}
        remarkPlugins={[
          questionTags,
          linkPlugin,
          customRemarkPlugin,
          imagePlugin,
          remarkGfm,
          remarkMath,
          remarkAdmonitions,
          remarkDirective,
          remarkKeyboardPlugin,
        ]}
        rehypePlugins={[
          typedTextPlugin,
          rehypeRaw,
          rehypeKatex,
          [
            rehypeLinkColours,
            {
              card: activity?.backgroundColor,
              callout: palette.background.paper,
            },
          ],
          authorAttributesPlugin,
        ]}
        components={components}
      >
        {markdown}
      </Markdown>
    </QuestionText>
  );
}
