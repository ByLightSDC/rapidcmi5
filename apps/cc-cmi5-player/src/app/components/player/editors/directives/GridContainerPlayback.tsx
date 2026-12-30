import { DirectiveEditorProps, NestedLexicalEditor } from '@mdxeditor/editor';
import { ContainerDirective } from 'mdast-util-directive';
import React, { useMemo } from 'react';
import { Box } from '@mui/material';
import {
  blockLayout,
  columnCard,
  learnerLayout,
  parseStyleString,
  plainStyle,
  resolveBlockMaxWidth,
} from '@rapid-cmi5/ui';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';

export const GridContainerPlayback: React.FC<
  DirectiveEditorProps<ContainerDirective>
> = ({ mdastNode }) => {
  const cards = mdastNode.attributes?.preset === 'cards';
  const columnCount = Math.max(mdastNode.children?.length ?? 0, 1);

  const containerStyles = useMemo(() => {
    const styles: React.CSSProperties = {
      position: 'relative',
      margin: 0,
      padding: 0,
      boxSizing: 'border-box',
      listStylePosition: 'inside',
    };

    const styleAttr = mdastNode.attributes?.style as string | undefined;
    if (styleAttr) {
      Object.assign(styles, plainStyle(parseStyleString(styleAttr)));
    }

    const bgColor = mdastNode.attributes?.backgroundColor as string | undefined;
    if (bgColor) {
      styles.backgroundColor = bgColor;
      styles.boxShadow = `0 0 0 100vmax ${bgColor}`;
      styles.clipPath = 'inset(0 -100vmax 0)';
    }

    const blockContentWidth = mdastNode.attributes?.contentWidth as
      | ContentWidthEnum
      | undefined;
    const maxWidth = resolveBlockMaxWidth(blockContentWidth);
    if (maxWidth) {
      styles.maxWidth = maxWidth;
      styles.marginLeft = 'auto';
      styles.marginRight = 'auto';
    }

    return styles;
  }, [
    mdastNode.attributes?.style,
    mdastNode.attributes?.backgroundColor,
    mdastNode.attributes?.contentWidth,
  ]);

  return (
    <Box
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
              ...(!mdastNode.attributes?.backgroundColor &&
                !containerStyles.backgroundColor && {
                  bgcolor: 'action.hover',
                }),
            },
      }}
      style={containerStyles}
      role="grid"
      aria-label="Grid layout container"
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
    </Box>
  );
};
