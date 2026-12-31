import { DirectiveEditorProps, NestedLexicalEditor } from '@mdxeditor/editor';
import { ContainerDirective } from 'mdast-util-directive';
import React, { useMemo } from 'react';

import { BlockSurface } from '../../../../../mdx/components/BlockSurface';
import {
  blockLayout,
  columnCard,
  learnerLayout,
} from '../../../../../../styles/theme';
import { parseStyleString } from '../../../../../markdown/MarkDownParser';
import { plainStyle } from '../../../../../markdown/authorAttributes';
import { resolveBlockMaxWidth } from '../../../../../../styles/lessonThemeStyles';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';

export const GridContainerPlayback: React.FC<
  DirectiveEditorProps<ContainerDirective>
> = ({ mdastNode }) => {
  const cards = mdastNode.attributes?.['preset'] === 'cards';
  const columnCount = Math.max(mdastNode.children?.length ?? 0, 1);

  const containerStyles = useMemo(() => {
    const styles: React.CSSProperties = {
      position: 'relative',
      margin: 0,
      padding: 0,
      boxSizing: 'border-box',
      listStylePosition: 'inside',
    };

    const styleAttr = mdastNode.attributes?.['style'] as string | undefined;
    if (styleAttr) {
      Object.assign(styles, plainStyle(parseStyleString(styleAttr)));
    }

    const blockContentWidth = mdastNode.attributes?.['contentWidth'] as
      | ContentWidthEnum
      | undefined;
    const maxWidth = resolveBlockMaxWidth(blockContentWidth);
    if (maxWidth) {
      styles.maxWidth = maxWidth;
      styles.marginLeft = 'auto';
      styles.marginRight = 'auto';
    }

    return styles;
  }, [mdastNode.attributes?.['style'], mdastNode.attributes?.['contentWidth']]);

  return (
    <BlockSurface
      fill={mdastNode.attributes?.['backgroundColor']}
      data-testid="directive-grid"
      sx={{
        '& > [data-lexical-editor]': {
          display: 'grid',
          gridTemplateColumns: `repeat(${columnCount}, minmax(0,1fr))`,
          gap: cards ? blockLayout.cards.gap : 2,
          ...(cards && { padding: 0 }),
          [learnerLayout.narrow.query]: {
            gridTemplateColumns: 'minmax(0,1fr)',
          },
        },
        '& [role="cell"]': cards
          ? {
              ...columnCard,
              minWidth: 0,
              overflowWrap: 'anywhere',
              boxSizing: 'border-box',
              border: 1,
              borderColor: 'divider',
            }
          : {
              minWidth: 0,
              p: 1.5,
              borderRadius: 1,
              ...(!mdastNode.attributes?.['backgroundColor'] &&
                !containerStyles.backgroundColor && {
                  bgcolor: 'action.hover',
                }),
            },
      }}
      style={containerStyles}
      role="grid"
      aria-label="Columns"
    >
      <NestedLexicalEditor<ContainerDirective>
        block={true}
        getContent={(node) => node.children}
        getUpdatedMdastNode={(node, children) => ({
          ...node,
          children: children as ContainerDirective['children'],
        })}
        contentEditableProps={{ role: 'none' }}
      />
    </BlockSurface>
  );
};
