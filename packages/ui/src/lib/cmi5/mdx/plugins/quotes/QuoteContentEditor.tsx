import {
  DirectiveEditorProps,
  syntaxExtensions$,
  useCellValues,
} from '@mdxeditor/editor';
import { useContext, useMemo, useRef, useState } from 'react';
import { ContainerDirective } from 'mdast-util-directive';
import { QuoteContentDirectiveNode } from './types';
import { Alert, Box, Stack, Typography } from '@mui/material';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { QuotesContext } from './QuotesContext';
import { useInlineMarkdown } from '../shared/inlineToMarkdown';
import { imgCache } from '../image/constants';
import { useCoursePresentation } from '../../contexts/PresentationContext';
import { fontPresets } from './constants';
import { useLessonThemeStyles } from '../../../../hooks/useLessonThemeStyles';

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
  const { avatar, carouselIndex, imageSource, preset } =
    useContext(QuotesContext);

  //#region Styles
  const { rc5Theme } = useCoursePresentation();
  const { blockPadding } = useLessonThemeStyles(rc5Theme);

  const scopedClass = useRef(
    `quote-block-${Math.random().toString(36).slice(2, 9)}`,
  ).current;

  const scopedAuthorClass = useRef(
    `quote-author-${Math.random().toString(36).slice(2, 9)}`,
  ).current;

  const fontStyles = useMemo(() => {
    const config = fontPresets[preset as keyof typeof fontPresets];
    return (
      <style>{`
            .${scopedClass} {
               background-color: transparent;
               font-size: ${config.fontSize};
               font-weight: ${config.fontWeight};
               line-height:${config.fontLineHeight};
   
            }
            .${scopedClass} p {
               text-align: ${config.textAlign};
            }
            .${scopedAuthorClass} {
               background-color: transparent;
               font-size: ${config.authorFontSize};
               font-weight: ${config.authorFontWeight};
            }
          `}</style>
    );
  }, [preset]);

  //#endregion

  const avatarImage = useMemo(() => {
    let imageDim = '72px';
    let borderRadius = '50%';
    if (preset === '3') {
      imageDim = '160px';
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
        className: scopedClass,
        'aria-label': `Quote ${cellIndex + 1}, content`,
      }}
    />
  );

  const authorEl = (
    <RC5NestedLexicalEditor<QuoteContentDirectiveNode>
      getContent={authorField.getContent}
      getUpdatedMdastNode={(node, paragraphChildren, refuse) => {
        const { author, avatar: savedAvatar } = node.attributes;
        const nextAuthor = authorField.serialize(paragraphChildren, refuse);
        if (nextAuthor === undefined) return node;
        const nextAvatar =
          cellIndex === carouselIndex ? (avatar ?? savedAvatar) : savedAvatar;
        if (nextAuthor === (author ?? '') && nextAvatar === savedAvatar) {
          return node;
        }

        return {
          ...node,
          attributes: {
            ...node.attributes,
            author: nextAuthor,
            avatar: nextAvatar,
          },
        };
      }}
      contentEditableProps={{
        className: scopedAuthorClass,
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
        minHeight: '60px',
        marginLeft: blockPadding,
        marginRight: blockPadding,
      }}
      role="quote"
      aria-label={`Quote ${cellIndex + 1}`}
    >
      {fontStyles}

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
          <Stack direction="column">
            {quoteBlock}
            {authorEl}
          </Stack>
        </Stack>
      )}
      {preset === '4' && (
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
          <Stack direction="column">
            {quoteBlock}
            {authorEl}
          </Stack>
        </Stack>
      )}
      {authorField.error && <Alert severity="error">{authorField.error}</Alert>}
    </Box>
  );
};
