import { useTheme } from '@mui/material/styles';
import Markdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { remarkAdmonitions } from './AdmonitionsPlugIn';
import { customRemarkPlugin, typedTextPlugin } from './CustomPlugIn';
import { imagePlugin } from './ImagePlugin';
import { linkPlugin } from './LinkPlugin';
import { rehypeLinkColours } from './rehypeLinkColours';
import { customMarkdownParser } from './MarkDownParser';
import { AuContextProps } from '@rapid-cmi5/cmi5-build-common';
import { remarkKeyboardPlugin } from './KeyboardPlugin';
import { markDownSlideStyle } from './styles';

export function MarkdownConvertorQuiz({
  markdown,
  auProps,
  lookupState,
  className = '',
}: {
  markdown: string;
  auProps?: AuContextProps;
  lookupState?: any;
  className?: string;
}) {
  const { activity, palette } = useTheme();

  return (
    <div className={`w-full max-w-none text-left ${className}`}>
      {markDownSlideStyle}
      <Markdown
        remarkPlugins={[
          //REF debugPlugin,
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
        ]}
        components={customMarkdownParser(auProps, lookupState)}
      >
        {markdown}
      </Markdown>
    </div>
  );
}
