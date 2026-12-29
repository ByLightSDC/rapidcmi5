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
  useTheme,
} from '@mui/material';

import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { editorInPlayback$ } from '../../state/vars';
import { AlignmentToolbarControls } from '../../components/AlignmentToolbarControls';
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
  const muiTheme = useTheme();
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
        backgroundColor: (theme: any) => `${theme.form.backgroundColor}`,
        borderColor: 'white',
        border: (theme: any) => `1px solid ${theme.palette.divider}`,
        '&:not(:last-child)': {
          borderBottom: 0,
        },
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
      >
        <Typography sx={{ fontWeight: 'bold' }} component="span">
          {title || (isPlayback ? '' : 'Untitled')}
        </Typography>
      </AccordionSummary>
      <AccordionDetails
        role="region"
        aria-labelledby={`${sectionId}-header`}
        sx={{ backgroundColor: muiTheme.palette.background.paper }}
      >
        {editable && (
          <SectionButtons block={editable} index={index} title={title} />
        )}

        <Box ref={contentRef} sx={{ position: 'relative' }}>
          {alignmentStyles}

          {isFocused && !isPlayback && (
            <Box
              sx={{
                position: 'absolute',
                top: 4,
                right: 4,
                zIndex: 10,
                display: 'flex',
                backgroundColor: muiTheme.palette.background.paper,
                borderRadius: 1,
              }}
            >
              <AlignmentToolbarControls
                currentAlignment={textAlign}
                onAlignmentChange={handleAlignmentChange}
                disabled={readOnly}
              />
            </Box>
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
