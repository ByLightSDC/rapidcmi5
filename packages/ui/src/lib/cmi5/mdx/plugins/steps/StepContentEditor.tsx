import {
  $isDirectiveNode,
  DirectiveEditorProps,
  NestedLexicalEditor,
  readOnly$,
  useCellValues,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';
import { useContext, useEffect, useMemo, useState } from 'react';
import { StepsContext } from './StepsContext';
import { ContainerDirective } from 'mdast-util-directive';
import { StepContentDirectiveNode } from './types';
import { useTheme } from '@mui/material';
import { editorInPlayback$ } from '../../state/vars';
import { AlignmentToolbarControls } from '../../components/AlignmentToolbarControls';
import { BlockTools } from '../../components/BlockTools';
import {
  TextAlign,
  useScopedAlignmentStyles,
} from '../shared/useScopedAlignmentStyles';
import { useFocusWithin } from '../shared/useFocusWithin';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';

/**
 * Stepper Content Editor for stepper plugin
 * @param props
 * @returns
 */
export const StepContentEditor: React.FC<
  DirectiveEditorProps<StepContentDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const { step, idPrefix } = useContext(StepsContext);
  const muiTheme = useTheme();
  const updateMdastNode = useMdastNodeUpdater();
  const [isPlayback, readOnly] = useCellValues(editorInPlayback$, readOnly$);

  const [contentIsVisible, setContentIsVisible] = useState(false);
  const [tabIndex, setTabIndex] = useState(-1);
  const { isFocused, ref: contentRef } = useFocusWithin<HTMLDivElement>();

  const rawTextAlign = mdastNode.attributes?.textAlign;
  const textAlign: TextAlign =
    rawTextAlign === 'center' || rawTextAlign === 'right'
      ? rawTextAlign
      : 'left';
  const { scopedClass, alignmentStyles } = useScopedAlignmentStyles(
    textAlign,
    'step-content',
  );

  /**
   * determine stepper index for aria labels
   * check current stepper selection to see if content should be displayed or hidden
   */
  useMemo(() => {
    parentEditor.update(() => {
      let myTabIndex = -1;
      // Other content between the steps does not count.
      const steps = lexicalNode
        .getParent()
        ?.getChildren()
        .filter(
          (item) =>
            $isDirectiveNode(item) &&
            item.getMdastNode().name === mdastNode.name,
        );
      if (steps) {
        myTabIndex = steps.findIndex(
          (item) => item.getKey() === lexicalNode.getKey(),
        );
        setTabIndex(myTabIndex);
        if (myTabIndex === step) {
          setContentIsVisible(true);
          return;
        }

        setContentIsVisible(false);
      }
    });
  }, [lexicalNode, mdastNode.name, parentEditor, step]);

  useEffect(() => {
    //REF
  }, [contentIsVisible]);

  const handleAlignmentChange = (value: 'left' | 'center' | 'right') => {
    updateMdastNode({
      ...mdastNode,
      attributes: {
        ...mdastNode.attributes,
        textAlign: value === 'left' ? undefined : value,
      },
    });
  };

  /**
   * Renders editable tab content
   */
  return (
    <div
      ref={contentRef}
      style={{
        display: contentIsVisible ? undefined : 'none',
        position: 'relative',
        border: isFocused ? '1px dashed' : '1px dashed transparent',
        borderColor: isFocused ? muiTheme.palette.divider : 'transparent',
        borderRadius: 4,
        padding: 4,
        // The alignment buttons have a row of their own above the content.
        paddingTop: isPlayback ? 4 : 36,
      }}
      role="tabpanel"
      id={`${idPrefix}-tabpanel-${tabIndex}`}
      aria-labelledby={`${idPrefix}-step-${tabIndex}`}
    >
      {alignmentStyles}

      {isFocused && !isPlayback && (
        <BlockTools sx={{ top: 2, right: 4 }}>
          <AlignmentToolbarControls
            currentAlignment={textAlign}
            onAlignmentChange={handleAlignmentChange}
            disabled={readOnly}
          />
        </BlockTools>
      )}

      <RC5NestedLexicalEditor<ContainerDirective>
        block={true}
        getContent={(node) => node.children}
        getUpdatedMdastNode={(node, children: any) => ({
          ...node,
          children,
        })}
        contentEditableProps={{
          className: scopedClass,
          'aria-label': mdastNode.attributes?.title
            ? `${mdastNode.attributes.title} step content`
            : `Step ${tabIndex + 1} content`,
        }}
      />
    </div>
  );
};
