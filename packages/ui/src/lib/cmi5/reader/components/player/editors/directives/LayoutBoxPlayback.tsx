import { DirectiveEditorProps, NestedLexicalEditor } from '@mdxeditor/editor';
import { ContainerDirective } from 'mdast-util-directive';
import React, { useRef } from 'react';

export const LayoutBoxPlayback: React.FC<
  DirectiveEditorProps<ContainerDirective>
> = ({ mdastNode }) => {
  const justifyContent =
    mdastNode.attributes?.['justifyContent'] || 'flex-start';
  const alignItems = mdastNode.attributes?.['alignItems'] || 'flex-start';

  // map justifyContent to text-align for full-row text blocks
  const textAlign =
    justifyContent === 'center'
      ? 'center'
      : justifyContent === 'flex-end'
        ? 'right'
        : 'left';

  // container (outer wrapper)
  const containerStyles: React.CSSProperties = {
    position: 'relative',
    listStylePosition: 'inside',
    boxSizing: 'border-box',
    padding: 0,
    margin: 0,
  };

  // add styles that are actually set
  if (mdastNode.attributes?.['width'])
    containerStyles.width = mdastNode.attributes?.['width'];
  if (mdastNode.attributes?.['height'])
    containerStyles.height = mdastNode.attributes?.['height'];

  // editor (inner contentEditable root)
  const editorStyles: React.CSSProperties = {
    padding: 0,
    backgroundColor: 'inherit',
  };

  if (mdastNode.attributes?.['width'])
    editorStyles.width = mdastNode.attributes?.['width'];
  if (mdastNode.attributes?.['height'])
    editorStyles.height = mdastNode.attributes?.['height'];

  // per-instance unique class
  const ceClass = useRef(
    `layoutbox-ce-root-${Math.random().toString(36).slice(2, 9)}`,
  ).current;

  return (
    <div data-testid="directive-layout-box" style={containerStyles}>
      {/* Scoped CSS: nested LayoutBoxes tile, text blocks new-line and obey text-align */}
      <style>{`
        .${ceClass} {
          display: flex;
          flex-direction: row;
          justify-content: ${justifyContent};
          align-items: ${alignItems};
          flex-wrap: wrap;
          gap: 0;
          background-color: inherit;
          box-sizing: border-box;
        }

        /* The text of a block in the box follows the box as well. */
        .${ceClass} :is(p, ul, ol, blockquote, h1, h2, h3, h4, h5, h6) {
          text-align: ${textAlign};
        }

        /* A text of the box itself takes a row, the parts of a block do not. */
        .${ceClass} > :is(p, ul, ol, blockquote, h1, h2, h3, h4, h5, h6) {
          flex: 0 0 100%;
          min-width: 100%;
        }

        /* Nested LayoutBoxes (decorator nodes) tile side-by-side */
        .${ceClass} [data-lexical-decorator="true"] {
          flex: 0 0 auto;
          min-width: auto;
        }
      `}</style>

      <NestedLexicalEditor<ContainerDirective>
        block={true}
        getContent={(node) => node.children}
        getUpdatedMdastNode={(node, children: any) => ({ ...node, children })}
        contentEditableProps={{
          className: ceClass,
          style: editorStyles,
        }}
      />
    </div>
  );
};
