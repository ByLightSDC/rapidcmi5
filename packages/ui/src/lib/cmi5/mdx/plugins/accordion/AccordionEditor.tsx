import {
  DirectiveEditorProps,
  readOnly$,
  syntaxExtensions$,
  useCellValues,
} from '@mdxeditor/editor';
import { ContainerDirective } from 'mdast-util-directive';
import {
  CSSProperties,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { Box, IconButton, SxProps, Tooltip } from '@mui/material';

/** Icons */
import DeleteIconButton from '../../components/DeleteIconButton';
import { BlockTools, NarrowBlockToolsRow } from '../../components/BlockTools';
import PaletteIcon from '@mui/icons-material/Palette';
import InsertLineReturnButton from '../../components/InsertLineReturnButton';

import { AccordionContext } from './AccordionContext';
import { AccordionDirectiveNode } from './types';

import { parseStyleString } from '../../../markdown/MarkDownParser';
import { editorInPlayback$ } from '../../state/vars';
import { useCoursePresentation } from '../../contexts/PresentationContext';
import {
  resolveLessonThemeCSS,
  resolveBlockMaxWidth,
} from '../../../../styles/lessonThemeStyles';
import { BlockAppearanceForm } from '../shared/BlockAppearanceForm';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { ColorSelectionPopover } from '../../../../colors/ColorSelectionPopover';
import { SHAPE_PRESET_COLORS } from '../../constants/colors';
import { useGutterRight } from '../shared/useGutterRight';
import { BackgroundColorTrigger } from '../../../../colors/BackgroundColorTrigger';
import { useBackgroundColors } from '../../../../hooks/useBackgroundColors';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { isSection, useOpenSections } from '../shared/useSections';

/**
 * Accordion Editor for accordion directives
 * @param param0
 * @returns
 */
export const AccordionEditor: React.FC<
  DirectiveEditorProps<AccordionDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const { rc5Theme } = useCoursePresentation();
  const resolvedThemeCSS = resolveLessonThemeCSS(rc5Theme);
  const blockPadding = resolvedThemeCSS
    ? (resolvedThemeCSS.blockPadding ?? '0px')
    : '32px';
  const [sxProps, setSxProps] = useState<SxProps>({});
  const [openSections, setOpenSections] = useOpenSections({
    lexicalNode,
    parentEditor,
  });
  const {
    backgroundColor,
    colorPickerAnchor,
    openPicker,
    pendingColor,
    pendingColorRef,
    setBackgroundColor,
    setColorPickerAnchor,
    setOverrideColor,
    setPendingColorAndRef,
  } = useBackgroundColors(mdastNode?.attributes?.['backgroundColor'] ?? '');
  const skipNextCloseRebuildRef = useRef(false);
  const [contentWidth, setContentWidth] = useState<
    ContentWidthEnum | undefined
  >(
    (mdastNode?.attributes as AccordionDirectiveNode['attributes'])
      ?.contentWidth,
  );
  const [blockAppearanceOpen, setBlockAppearanceOpen] = useState(false);
  const blockMaxWidth = resolveBlockMaxWidth(contentWidth);
  const { containerRef, gutterRef, menuRight } = useGutterRight(
    resolvedThemeCSS,
    blockMaxWidth,
  );

  const [isPlayback, readOnly, syntaxExtensions] = useCellValues(
    editorInPlayback$,
    readOnly$,
    syntaxExtensions$,
  );

  const toggleSection = (section: number) =>
    setOpenSections(
      openSections.includes(section)
        ? openSections.filter((number) => number !== section)
        : [...openSections, section],
    );

  const canChangeSections =
    !isPlayback &&
    !readOnly &&
    mdastNode.children.every((item) => isSection(item, 'accordionContent'));

  /**
   * Clears the background color
   */
  const handleClearColor = useCallback(() => {
    setColorPickerAnchor(null);
    skipNextCloseRebuildRef.current = true;
    setOverrideColor('');
    parentEditor.update(
      () => {
        const attrs = { ...mdastNode.attributes };
        delete attrs.backgroundColor;
        lexicalNode.setMdastNode({ ...mdastNode, attributes: attrs });
      },
      { discrete: true },
    );
  }, [lexicalNode, mdastNode, parentEditor]);

  /**
   * UE Synchs the look of the block
   */
  useEffect(() => {
    if (mdastNode.attributes.style) {
      try {
        const theSx = parseStyleString(mdastNode.attributes.style);
        setSxProps(theSx);
      } catch (e) {
        // no styles applied
      }
    }
    const bgColor =
      (mdastNode.attributes as AccordionDirectiveNode['attributes'])
        ?.backgroundColor ?? '';
    setOverrideColor(bgColor);
    setContentWidth(
      (mdastNode.attributes as AccordionDirectiveNode['attributes'])
        ?.contentWidth,
    );
  }, [mdastNode]);

  // Outer box: full-width background color band when backgroundColor is set.
  const outerSx: SxProps = backgroundColor
    ? {
        boxShadow: `0 0 0 100vmax ${backgroundColor}`,
        clipPath: `inset(0 -100vmax 0)`,
        backgroundColor,
        paddingTop: blockPadding,
        paddingBottom: blockPadding,
      }
    : {};

  const innerSx: SxProps = blockMaxWidth
    ? { maxWidth: blockMaxWidth, marginLeft: 'auto', marginRight: 'auto' }
    : {};

  /**
   * Render Accordion and Nested Content
   */
  return (
    <>
      <Box
        data-testid="directive-accordion"
        ref={containerRef}
        {...(backgroundColor ? { 'data-bgcolor': 'true' } : {})}
        {...(contentWidth !== undefined
          ? { 'data-block-override': 'true' }
          : {})}
        {...(contentWidth !== undefined
          ? {
              style: {
                '--block-max-width': blockMaxWidth ?? 'none',
              } as CSSProperties,
            }
          : {})}
        sx={{
          padding: 0,
          position: 'relative',
          ...outerSx,
          ...sxProps,
          margin: 0,
        }}
      >
        {!isPlayback && <NarrowBlockToolsRow />}
        <Box
          sx={{
            width: '100%',
            border: 1,
            borderColor: 'divider',
            borderRadius: 1.5,
            backgroundColor: 'background.paper',
            '& [data-lexical-editor="true"]': {
              backgroundColor: 'transparent',
            },
            // The sections fill the frame, with a line between two of them.
            '& > [data-lexical-editor="true"]': {
              padding: 0,
              '& > * + *': { borderTop: 1, borderColor: 'divider' },
            },
            ...innerSx,
          }}
        >
          <AccordionContext.Provider
            value={{
              openSections,
              toggleSection,
              editable: canChangeSections
                ? {
                    lexicalNode,
                    parentEditor,
                    count: mdastNode.children.length,
                  }
                : undefined,
            }}
          >
            <RC5NestedLexicalEditor<ContainerDirective>
              ownsBlock
              block={true}
              getContent={(node) => {
                return node.children;
              }}
              getUpdatedMdastNode={(node, children: any) => ({
                ...node,
                children,
              })}
              contentEditableProps={{ 'aria-label': 'Accordion sections' }}
            />
          </AccordionContext.Provider>
        </Box>

        {/* Gutter buttons — absolutely positioned outside decorator at S/M, inside at L/None */}
        {!isPlayback && (
          <BlockTools
            ref={gutterRef as any}
            sx={{
              top: backgroundColor ? `calc(${blockPadding} + 9px)` : '9px',
              right: `calc(${menuRight} + 8px)`,
            }}
          >
            <Tooltip title="Block Appearance">
              <IconButton
                onClick={() => setBlockAppearanceOpen(true)}
                size="small"
              >
                <PaletteIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <BackgroundColorTrigger
              currentColor={
                backgroundColor ? { color: pendingColor } : undefined
              }
              onTrigger={openPicker}
            />
            <InsertLineReturnButton
              parentEditor={parentEditor}
              lexicalNode={lexicalNode}
            />
            <DeleteIconButton
              onDelete={() => {
                parentEditor.update(() => {
                  if (lexicalNode.getPreviousSibling()) {
                    lexicalNode.selectPrevious();
                  } else {
                    lexicalNode.selectNext();
                  }
                  lexicalNode.remove();
                });
              }}
            />
          </BlockTools>
        )}
      </Box>

      {/* Background Color Popover */}
      <ColorSelectionPopover
        anchorEl={colorPickerAnchor}
        onClose={() => {
          setColorPickerAnchor(null);
          if (skipNextCloseRebuildRef.current) {
            skipNextCloseRebuildRef.current = false;
            return;
          }
          const latest = pendingColorRef.current;
          if (latest !== backgroundColor) {
            setBackgroundColor(latest);
            parentEditor.update(
              () => {
                const attrs = { ...mdastNode.attributes };
                if (latest) {
                  attrs.backgroundColor = latest;
                } else {
                  delete attrs.backgroundColor;
                }
                lexicalNode.setMdastNode({ ...mdastNode, attributes: attrs });
              },
              { discrete: true },
            );
          }
        }}
        lastColor={pendingColor}
        palette={SHAPE_PRESET_COLORS}
        onPickColor={(color) => {
          setPendingColorAndRef(color);
        }}
        onClear={handleClearColor}
        noneLabel="No background"
      />

      <BlockAppearanceForm
        open={blockAppearanceOpen}
        currentContentWidth={contentWidth}
        onClose={() => setBlockAppearanceOpen(false)}
        onSave={(newContentWidth) => {
          setContentWidth(newContentWidth);
          parentEditor.update(
            () => {
              const attrs = { ...mdastNode.attributes } as Record<
                string,
                string
              >;
              if (newContentWidth) {
                attrs['contentWidth'] = newContentWidth;
              } else {
                delete attrs['contentWidth'];
              }
              lexicalNode.setMdastNode({ ...mdastNode, attributes: attrs });
            },
            { discrete: true },
          );
        }}
      />
    </>
  );
};
