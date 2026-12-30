import { learnerLayout } from '../../../../styles/theme/learner';
import {
  DirectiveEditorProps,
  readOnly$,
  useCellValues,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';
import { useContext, useMemo, useState } from 'react';
import { TabsContext } from './TabsContext';
import { ContainerDirective } from 'mdast-util-directive';
import { TabContentDirectiveNode } from './types';
import { useTheme } from '@mui/material';
import { editorInPlayback$ } from '../../state/vars';
import { AlignmentToolbarControls } from '../../components/AlignmentToolbarControls';
import { createPortal } from 'react-dom';
import {
  TextAlign,
  useScopedAlignmentStyles,
} from '../shared/useScopedAlignmentStyles';
import { useFocusWithin } from '../shared/useFocusWithin';
import { TAB_CONTENT_MIN_HEIGHT } from '../../constants/directiveLayout';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';

/**
 * Tab Content Editor for tabs plugin
 * @param props
 * @returns
 */
export const TabContentEditor: React.FC<
  DirectiveEditorProps<TabContentDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const { tab, idPrefix, alignmentSlot } = useContext(TabsContext);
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
    'tab-content',
  );

  /**
   * determine tab index for aria labels
   * check current tab selection to see if content should be displayed or hidden
   */
  useMemo(() => {
    parentEditor.update(() => {
      let myTabIndex = -1;
      const parentKeys = lexicalNode.getParent()?.getChildrenKeys();
      if (parentKeys) {
        myTabIndex = parentKeys?.indexOf(lexicalNode.getKey());
        setTabIndex(myTabIndex);
        if (myTabIndex === tab) {
          setContentIsVisible(true);
          return;
        }

        setContentIsVisible(false);
      }
    });
  }, [lexicalNode, parentEditor, tab]);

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
        outline: 'var(--rc-line-width) dashed',
        outlineColor: isFocused ? muiTheme.palette.divider : 'transparent',
        borderRadius: 4,
        paddingTop: isPlayback ? learnerLayout.tabInset : 0,
      }}
      role="tabpanel"
      id={`${idPrefix}-tabpanel-${tabIndex}`}
      aria-labelledby={`${idPrefix}-tab-${tabIndex}`}
      tabIndex={0}
    >
      {alignmentStyles}

      {contentIsVisible &&
        !isPlayback &&
        !readOnly &&
        (alignmentSlot
          ? createPortal(
              <AlignmentToolbarControls
                currentAlignment={textAlign}
                onAlignmentChange={handleAlignmentChange}
              />,
              alignmentSlot,
            )
          : isFocused && (
              <div>
                <AlignmentToolbarControls
                  currentAlignment={textAlign}
                  onAlignmentChange={handleAlignmentChange}
                  disabled={readOnly}
                />
              </div>
            ))}

      <RC5NestedLexicalEditor<ContainerDirective>
        block={true}
        getContent={(node) => node.children}
        getUpdatedMdastNode={(node, children: any) => {
          return { ...node, children };
        }}
        contentEditableProps={{
          className: scopedClass,
          style: {
            paddingInline: 0,
            minHeight: TAB_CONTENT_MIN_HEIGHT,
          },
          'aria-label': mdastNode.attributes?.title
            ? `${mdastNode.attributes.title} tab content`
            : `Tab ${tabIndex + 1} content`,
        }}
      />
    </div>
  );
};
