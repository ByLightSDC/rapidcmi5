import {
  DirectiveEditorProps,
  readOnly$,
  useCellValues,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useId,
} from 'react';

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

import { ChevronDown, ChevronRight } from 'lucide-react';
import { controlSizes } from '../../../../styles/theme/controls';
import { editorInPlayback$ } from '../../state/vars';
import { AlignmentToolbarControls } from '../../components/AlignmentToolbarControls';

import {
  TextAlign,
  useScopedAlignmentStyles,
} from '../shared/useScopedAlignmentStyles';

import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { SectionBar } from '../shared/SectionBar';
import { useButtonKeys } from '../shared/useButtonKeys';
import type { Block } from '../shared/useSections';

const RowActions = createContext<ReactNode>(null);

// Commands sit beside the summary so a button is never nested in a button.
function AccordionHeading({ children }: { children?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
      {children}
      {useContext(RowActions)}
    </Box>
  );
}

interface SectionButtonsProps {
  addSlot?: HTMLElement | null;
  isOpen?: boolean;
  block: Block & { count: number };
  index: number;
  title?: string;
}

/**
 * The buttons of an open section. Their group takes the focus after a removal,
 * because a second Enter on the header would close the section again.
 */
function SectionButtons({
  block,
  index,
  title,
  addSlot,
  isOpen,
}: SectionButtonsProps) {
  const ref = useButtonKeys<HTMLDivElement>();
  const focusGroup = useCallback(() => ref.current?.focus(), [ref]);

  return (
    <Box
      ref={ref}
      sx={{ ml: 'auto' }}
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
        addSlot={addSlot}
        collapsed={!isOpen}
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
    <RowActions.Provider
      value={
        editable && (
          <>
            {isOpen && !isPlayback && !readOnly && (
              <Box
                data-rc-alignment=""
                sx={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  flexWrap: 'wrap',
                }}
              >
                <AlignmentToolbarControls
                  currentAlignment={textAlign}
                  onAlignmentChange={handleAlignmentChange}
                />
              </Box>
            )}

            {index === 0 && accordion.header}
            <SectionButtons
              block={editable}
              index={index}
              title={title}
              isOpen={isOpen}
              addSlot={
                index ===
                (accordion.openSections.length
                  ? Math.min(...accordion.openSections)
                  : editable.count - 1)
                  ? accordion.addSlot
                  : null
              }
            />
          </>
        )
      }
    >
      <Accordion
        disableGutters
        expanded={isOpen}
        onChange={() => accordion?.toggleSection(index)}
        slots={{ heading: AccordionHeading }}
        sx={{
          width: '100%',
          '&:not(:focus-within) > :first-child [data-rc-alignment]': {
            display: 'none',
          },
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
          expandIcon={
            isOpen ? (
              <ChevronDown size={controlSizes.icon} />
            ) : (
              <ChevronRight size={controlSizes.icon} />
            )
          }
          aria-controls={`${sectionId}-content`}
          id={`${sectionId}-header`}
          sx={{
            flexDirection: 'row-reverse',
            gap: 1.5,
            flex: '1 1 min-content',
            width: 'auto',
            '& .MuiAccordionSummary-expandIconWrapper': {
              color: 'var(--rc-link)',
              transform: 'none',
            },
            '& .MuiAccordionSummary-expandIconWrapper.Mui-expanded': {
              transform: 'none',
            },
            minWidth: 0,
            overflowWrap: 'anywhere',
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
          sx={{ pt: 0, pr: 2, pb: 2, pl: 5.5 }}
        >
          <Box>
            {alignmentStyles}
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
    </RowActions.Provider>
  );
};
