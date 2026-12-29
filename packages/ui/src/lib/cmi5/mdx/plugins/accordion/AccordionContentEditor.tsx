import {
  DirectiveEditorProps,
  readOnly$,
  useCellValues,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';
import { useCallback, useContext, useId } from 'react';

import { ContainerDirective } from 'mdast-util-directive';
import { AccordionContext } from './AccordionContext';
import { DEFAULT_ACCORDION } from './constants';
import { AccordionContentDirectiveNode } from './types';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Typography,
} from '@mui/material';

import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { editorInPlayback$ } from '../../state/vars';
import { AlignmentToolbarControls } from '../../components/AlignmentToolbarControls';
import { BLOCK_TOOLS_ROOM, BlockTools } from '../../components/BlockTools';
import {
  TextAlign,
  useScopedAlignmentStyles,
} from '../shared/useScopedAlignmentStyles';
import { useFocusWithin } from '../shared/useFocusWithin';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { SectionBar } from '../shared/SectionBar';
import { useButtonKeys } from '../shared/useButtonKeys';
import type { Block } from '../shared/useSections';

interface SectionButtonsProps {
  block: Block & { count: number };
  index: number;
  title?: string;
}

/**
 * The buttons of an open section. Their group takes the focus after a removal,
 * because a second Enter on the header would close the section again.
 */
function SectionButtons({ block, index, title }: SectionButtonsProps) {
  const ref = useButtonKeys<HTMLDivElement>();
  const focusGroup = useCallback(() => ref.current?.focus(), [ref]);

  return (
    <Box
      ref={ref}
      role="group"
      aria-label={`${title || 'Untitled'} section`}
      tabIndex={-1}
    >
      <SectionBar
        lexicalNode={block.lexicalNode}
        parentEditor={block.parentEditor}
        noun="section"
        index={index}
        count={block.count}
        name={title ?? ''}
        newSection={DEFAULT_ACCORDION}
        focusSection={focusGroup}
        isVertical
        isInSection
      />
    </Box>
  );
}

/**
 * Accordion Content Editor for accordion plugin
 * @param props
 * @returns
 */
export const AccordionContentEditor: React.FC<
  DirectiveEditorProps<AccordionContentDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const sectionId = useId();
  const accordion = useContext(AccordionContext);
  const headerRef = useButtonKeys<HTMLDivElement>();
  const siblings = parentEditor
    .getEditorState()
    .read(() => lexicalNode.getParent()?.getChildrenKeys() ?? []);
  const index = siblings.indexOf(lexicalNode.getKey());
  const isOpen = accordion?.openSections.includes(index);
  const editable = accordion?.editable;
  const title = mdastNode.attributes?.title;
  const { isFocused, ref: contentRef } = useFocusWithin<HTMLDivElement>();
  const updateMdastNode = useMdastNodeUpdater();
  const [isPlayback, readOnly] = useCellValues(editorInPlayback$, readOnly$);

  const rawTextAlign = mdastNode.attributes?.textAlign;
  const textAlign: TextAlign =
    rawTextAlign === 'center' || rawTextAlign === 'right'
      ? rawTextAlign
      : 'left';
  const { scopedClass, alignmentStyles } = useScopedAlignmentStyles(
    textAlign,
    'accordion-content',
  );

  const handleAlignmentChange = (value: 'left' | 'center' | 'right') => {
    updateMdastNode({
      ...mdastNode,
      attributes: {
        ...mdastNode.attributes,
        textAlign: value === 'left' ? undefined : value,
      },
    });
  };

  return (
    <Accordion
      expanded={isOpen}
      onChange={() => accordion?.toggleSection(index)}
      slots={{ heading: 'div' }}
      sx={{
        width: '100%',
        // The accordion around the sections draws their frame.
        backgroundColor: 'transparent',
        backgroundImage: 'none',
        boxShadow: 'none',
        '&::before': {
          display: 'none',
        },
      }}
    >
      <AccordionSummary
        ref={headerRef}
        expandIcon={<ExpandMoreIcon color="primary" />}
        aria-controls={`${sectionId}-content`}
        id={`${sectionId}-header`}
        sx={{
          flexDirection: 'row-reverse',
          gap: '12px',
          paddingRight: isPlayback ? undefined : BLOCK_TOOLS_ROOM,
        }}
      >
        <Typography sx={{ fontWeight: 600 }} component="span">
          {title || (isPlayback ? '' : 'Untitled')}
        </Typography>
      </AccordionSummary>
      <AccordionDetails
        role="region"
        aria-labelledby={`${sectionId}-header`}
        // The text starts below the title, after the fold icon.
        sx={{ padding: '0 16px 16px 44px' }}
      >
        {editable && (
          <SectionButtons block={editable} index={index} title={title} />
        )}

        <Box
          ref={contentRef}
          sx={{
            position: 'relative',
            // The alignment buttons have a row of their own above the content.
            paddingTop: isPlayback ? 0 : '36px',
          }}
        >
          {alignmentStyles}

          {isFocused && !isPlayback && (
            <BlockTools sx={{ top: '2px', right: 0 }}>
              <AlignmentToolbarControls
                currentAlignment={textAlign}
                onAlignmentChange={handleAlignmentChange}
                disabled={readOnly}
              />
            </BlockTools>
          )}

          {/* A section inside this one belongs to no accordion, so it opens by itself. */}
          <AccordionContext.Provider value={undefined}>
            <RC5NestedLexicalEditor<ContainerDirective>
              block={true}
              getContent={(node) => {
                return node.children;
              }}
              getUpdatedMdastNode={(node, children: any) => ({
                ...node,
                children,
              })}
              contentEditableProps={{
                className: scopedClass,
                'aria-label': mdastNode.attributes?.title
                  ? `${mdastNode.attributes.title} content`
                  : 'Accordion panel content',
              }}
            />
          </AccordionContext.Provider>
        </Box>
      </AccordionDetails>
    </Accordion>
  );
};
