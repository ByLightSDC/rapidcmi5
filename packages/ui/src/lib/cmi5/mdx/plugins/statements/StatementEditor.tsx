import { Lightbulb } from 'lucide-react';
import { blockLayout } from '../../../../styles/theme/blocks';
import { DirectiveEditorProps } from '@mdxeditor/editor';
import { useContext, useMemo, useRef, useState } from 'react';
import { ContainerDirective } from 'mdast-util-directive';
import { StatementDirectiveNode } from './types';
import { Box, Stack } from '@mui/material';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { StatementsContext } from './StatementsContext';

import { useCoursePresentation } from '../../contexts/PresentationContext';
import { statementFontPresets } from './constants';
import { useLessonThemeStyles } from '../../../hooks/useLessonThemeStyles';

/**
 * Statement Content Editor for the Statements plugin.
 * Renders a single statement within a statements container with a nested editor.
 */
export const StatementEditor: React.FC<
  DirectiveEditorProps<StatementDirectiveNode>
> = ({ lexicalNode, parentEditor }) => {
  const [cellIndex, setCellIndex] = useState(-1);
  // A statement outside a statements block has no layout of its own.
  const { preset = '1' } = useContext(StatementsContext);

  //#region Styles
  const { rc5Theme } = useCoursePresentation();
  const { blockPadding } = useLessonThemeStyles(rc5Theme);

  const scopedClass = useRef(
    `statement-block-${Math.random().toString(36).slice(2, 9)}`,
  ).current;

  const fontStyles = useMemo(() => {
    const config =
      statementFontPresets[preset as keyof typeof statementFontPresets];
    return (
      <style>{`
            .${scopedClass} {
               font-size: ${config.fontSize};
               font-weight: ${config.fontWeight};
               line-height:${config.fontLineHeight};

            }
            .${scopedClass} p {
               text-align: ${config.textAlign};
            }
           
          `}</style>
    );
  }, [preset]);

  //#endregion

  const statementBlock = (
    <RC5NestedLexicalEditor<ContainerDirective>
      block={true}
      getContent={(node) => node.children}
      getUpdatedMdastNode={(node, children: any) => ({
        ...node,
        children,
      })}
      contentEditableProps={{
        className: scopedClass,
        'aria-label': `Statement ${cellIndex + 1} content`,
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
        marginInline: preset === '5' ? 0 : { xs: 0, sm: blockPadding },
      }}
      role="statement"
      aria-label={`Statement ${cellIndex + 1}`}
    >
      {fontStyles}
      {preset === '5' && (
        <Stack
          direction="row"
          sx={{
            gap: blockLayout.quote.gap,
            '& > svg': {
              flexShrink: 0,
              mt: blockLayout.statement.iconOffset,
              color: 'var(--rc-link)',
            },
            '& > [data-lexical-editor]': {
              minWidth: 0,
              flex: 1,
              padding: 0,
              '& > h3': {
                fontFamily: 'var(--rc-heading-font)',
                fontWeight: 'var(--rc-heading-weight)',
                color: 'var(--rc-heading)',
                fontSize: blockLayout.quote.size,
                lineHeight: blockLayout.quote.leading,
                letterSpacing: blockLayout.quote.tracking,
                margin: 0,
                mb: blockLayout.quote.authorGap,
              },
              '& > p': { margin: 0 },
            },
          }}
        >
          <Lightbulb size={blockLayout.quote.icon} aria-hidden />
          {statementBlock}
        </Stack>
      )}
      {preset === '1' && (
        <Stack
          direction="column"
          spacing={2}
          sx={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 2,
            paddingBottom: 0,
            marginInline: { xs: 0, sm: '25%' },
          }}
        >
          <Box
            sx={{
              height: '2px',
              backgroundColor: 'divider',
              width: '100%',
            }}
          />
          <Box />
          <Box component="strong" sx={{ alignSelf: 'stretch' }}>
            {statementBlock}
          </Box>
          <Box />
          <Box
            sx={{
              height: '2px',
              backgroundColor: 'divider',
              width: '100%',
            }}
          />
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
            paddingBottom: 0,
            paddingTop: 0,
          }}
        >
          <Box
            sx={{
              height: '4px',
              backgroundColor: 'primary.main',
              width: '10%',
            }}
          />
          <Box sx={{ alignSelf: 'stretch' }}>{statementBlock}</Box>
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
            paddingBottom: 0,
            paddingTop: 0,
          }}
        >
          <Stack direction="column" width="100%" minWidth={0}>
            {statementBlock}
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
            paddingBottom: 0,
            paddingTop: 0,
          }}
        >
          <Stack direction="column" width="100%" minWidth={0}>
            <Box
              sx={{
                margin: '8px',
                marginBottom: '16px', //this matches NestedLexicalEditor padding
                height: '6px',
                backgroundColor: 'primary.main',
                width: '10%',
              }}
            />
            <strong>{statementBlock}</strong>
          </Stack>
        </Stack>
      )}
    </Box>
  );
};
