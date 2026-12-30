import { Quote } from 'lucide-react';
import { blockLayout } from '../../../../styles/theme/blocks';
import {
  DirectiveEditorProps,
  syntaxExtensions$,
  useCellValues,
} from '@mdxeditor/editor';
import { $getNodeByKey, HISTORIC_TAG, SKIP_DOM_SELECTION_TAG } from 'lexical';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import { ContainerDirective } from 'mdast-util-directive';
import { QuoteContentDirectiveNode } from './types';
import { Alert, Box, Stack } from '@mui/material';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { QuotesContext } from './QuotesContext';
import { useInlineMarkdown } from '../shared/inlineToMarkdown';
import { PASS_ON_TAG } from '../shared/passToSlide';
import { imgCache } from '../image/constants';
import { useCoursePresentation } from '../../contexts/PresentationContext';
import { fontPresets } from './constants';
import { useLessonThemeStyles } from '../../../hooks/useLessonThemeStyles';

/**
 * Quote Content Editor for the Quotes plugin.
 * Renders a single quote within a quotes container with a nested editor.
 */
export const QuoteContentEditor: React.FC<
  DirectiveEditorProps<QuoteContentDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const [syntaxExtensions] = useCellValues(syntaxExtensions$);
  const authorField = useInlineMarkdown(
    mdastNode.attributes.author || '',
    syntaxExtensions,
  );
  const [cellIndex, setCellIndex] = useState(-1);
  // A quote outside a quotes block has no layout of its own.
  const { imageSource, photos, preset = '1' } = useContext(QuotesContext);

  // The list of quotes takes over the nodes of the block when it loads, so this
  // names the quote in both. A pasted quote gets a name of its own.
  const quoteKey = lexicalNode.getKey();
  useLayoutEffect(() => {
    mdastNode.data = { ...mdastNode.data, quoteKey };
  }, [mdastNode, quoteKey]);

  // The block holds the photo, and Undo changes it there. The list of quotes
  // loads only once, so its quote takes the photo here, before it is written
  // back. Undo has a step for the block already and gets none for this.
  const isPhotoKnown = photos?.has(quoteKey);
  const avatar = photos?.get(quoteKey);
  useEffect(() => {
    if (!isPhotoKnown || avatar === mdastNode.attributes.avatar) return;
    parentEditor.update(
      () => {
        const node = $getNodeByKey<typeof lexicalNode>(quoteKey);
        node?.setMdastNode({
          ...mdastNode,
          attributes: { ...mdastNode.attributes, avatar },
        });
      },
      { tag: [HISTORIC_TAG, PASS_ON_TAG, SKIP_DOM_SELECTION_TAG] },
    );
  }, [avatar, isPhotoKnown, mdastNode, parentEditor, quoteKey]);

  //#region Styles
  const { rc5Theme } = useCoursePresentation();
  const { blockPadding } = useLessonThemeStyles(rc5Theme);

  const compact = preset === '4';
  const config = fontPresets[preset as keyof typeof fontPresets];

  const avatarImage = useMemo(() => {
    let imageDim: number = blockLayout.avatar.normal;
    let borderRadius = '50%';
    if (preset === '3') {
      imageDim = blockLayout.avatar.large;
      borderRadius = '';
    }
    return (
      <>
        {imageSource && (
          <img
            style={{
              width: imageDim,
              height: imageDim,
              borderRadius: borderRadius,
              objectFit: 'cover',
            }}
            src={imgCache.read(imageSource)}
            alt="Author Headshot"
          />
        )}
      </>
    );
  }, [imageSource, preset]);

  const quoteBlock = (
    <RC5NestedLexicalEditor<ContainerDirective>
      block={true}
      getContent={(node) => node.children}
      getUpdatedMdastNode={(node, children: any) => ({
        ...node,
        children,
      })}
      contentEditableProps={{
        className: 'quote-text',
        'aria-label': `Quote ${cellIndex + 1}, content`,
      }}
    />
  );

  const authorEl = (
    <RC5NestedLexicalEditor<QuoteContentDirectiveNode>
      singleLine
      getContent={(node) =>
        authorField.getContent(node.attributes.author ?? '')
      }
      getUpdatedMdastNode={(node, paragraphChildren, refuse) => {
        const author = authorField.serialize(paragraphChildren, refuse);
        if (author === undefined || author === (node.attributes.author ?? '')) {
          return node;
        }

        return { ...node, attributes: { ...node.attributes, author } };
      }}
      contentEditableProps={{
        className: 'quote-author',
        'aria-label': 'Author Name',
      }}
    />
  );

  /**
   * Determine content index for accessibility labels
   */
  useMemo(() => {
    parentEditor.update(() => {
      let myCellIndex = -1;
      const parentKeys = lexicalNode.getParent()?.getChildrenKeys();

      if (parentKeys) {
        myCellIndex = parentKeys?.indexOf(lexicalNode.getKey());
        setCellIndex(myCellIndex);
      }
    });
  }, [lexicalNode, parentEditor]);

  return (
    <Box
      sx={{
        position: 'relative',
        minHeight: blockLayout.minHeight,
        marginInline: compact ? 0 : { xs: 0, sm: blockPadding },
        // A table measures the space it gets from its column. A centred field
        // that sizes itself from the table would leave it with no width.
        '& .quote-text:has(table)': { alignSelf: 'stretch', minWidth: 0 },
        '& .quote-text, & .quote-text > p': {
          fontFamily: 'var(--rc-heading-font)',
          fontSize: compact ? blockLayout.quote.size : config.fontSize,
          fontWeight: compact ? 'var(--rc-heading-weight)' : config.fontWeight,
          lineHeight: compact
            ? blockLayout.quote.leading
            : (config.fontLineHeight ?? 'inherit'),
          letterSpacing: compact ? blockLayout.quote.tracking : 'inherit',
          textAlign: config.textAlign,
          color: 'var(--rc-heading)',
        },
        '& .quote-author, & .quote-author > p': {
          fontFamily: 'var(--rc-ui)',
          fontSize: compact ? 'var(--rc-prose-body)' : config.authorFontSize,
          fontWeight: config.authorFontWeight,
          color: 'var(--rc-text)',
        },
        ...(compact && {
          '& :is(.quote-text, .quote-author) > p': { margin: 0 },
        }),
      }}
      role="quote"
      aria-label={`Quote ${cellIndex + 1}`}
    >
      {preset === '1' && (
        <Stack
          direction="column"
          spacing={2}
          sx={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 2,
            paddingBottom: 0, //controlled by parent, lesson setting
            paddingTop: 0,
          }}
        >
          {avatarImage}
          {quoteBlock}
          {authorEl}
        </Stack>
      )}
      {preset === '2' && (
        <Stack
          direction="column"
          spacing={2}
          sx={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 2,
            paddingBottom: 0, //controlled by parent, lesson setting
            //REF paddingTop: 0, NestedLexicalEditor has overly fat padding, trying to balance top padding against it
          }}
        >
          {avatarImage}
          {quoteBlock}
          {authorEl}
        </Stack>
      )}
      {preset === '3' && (
        <Stack
          direction="row"
          spacing={2}
          sx={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 2,
            paddingBottom: 0, //controlled by parent, lesson setting
            paddingTop: 0,
          }}
        >
          {avatarImage}
          <Stack
            direction="column"
            sx={{ minWidth: 0, '&:has(table)': { flex: 1 } }}
          >
            {quoteBlock}
            {authorEl}
          </Stack>
        </Stack>
      )}
      {compact && (
        <Stack
          direction="row"
          sx={{
            gap: blockLayout.quote.gap,
            '& > svg': { flex: 'none', color: 'var(--rc-link)' },
          }}
        >
          <Quote size={blockLayout.quote.icon} aria-hidden />
          <Stack
            sx={{ flex: 1, minWidth: 0, gap: blockLayout.quote.authorGap }}
          >
            {quoteBlock}
            <Stack direction="row" alignItems="center" gap={1}>
              {avatarImage}
              <Box sx={{ minWidth: 0, flex: 1 }}>{authorEl}</Box>
            </Stack>
          </Stack>
        </Stack>
      )}
      {authorField.error && <Alert severity="error">{authorField.error}</Alert>}
    </Box>
  );
};
