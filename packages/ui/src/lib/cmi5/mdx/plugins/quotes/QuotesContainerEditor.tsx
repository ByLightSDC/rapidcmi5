import {
  DirectiveEditorProps,
  readOnly$,
  useCellValues,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';

import { ContainerDirective } from 'mdast-util-directive';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { editorInPlayback$ } from '../../state/vars';
import { parseStyleString } from '../../../markdown/MarkDownParser';

import { blockLayout } from '../../../../styles/theme/blocks';
import { alpha, Box, SxProps, useTheme } from '@mui/material';

import { Quote } from 'lucide-react';
import { BlockHeader } from '../../components/BlockHeader';
import { ToolbarButton } from '../../../../inputs/buttons/ToolButton';
import { useButtonKeys } from '../shared/useButtonKeys';

import { QuotePreset, QuotesContainerDirectiveNode } from './types';
import { QUOTE_PRESETS } from './constants';

import { useCoursePresentation } from '../../contexts/PresentationContext';
import {
  resolveLessonThemeCSS,
  resolveBlockPadding,
} from '../../../../styles/lessonThemeStyles';

import { ColorSelectionPopover } from '../../../../colors/ColorSelectionPopover';
import { SHAPE_PRESET_COLORS } from '../../constants/colors';
import { findMatchingQuotePreset } from './methods';

import { QuotesContextProvider } from './QuotesContext';
import QuotesSettings from './QuotesSettings';
import { useBackgroundColors } from '../../../../hooks/useBackgroundColors';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';

/**
 * Quotes Container Editor for grid layout directive.
 * Renders a quotes container with settings modal for layout preset selection.
 * The background extends across the page.
 */
export const QuotesContainerEditor: React.FC<
  DirectiveEditorProps<QuotesContainerDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const updateMdastNode = useMdastNodeUpdater();
  const [isConfiguring, setIsConfiguring] = useState(false);
  const [isPlayback, readOnly] = useCellValues(editorInPlayback$, readOnly$);
  const headerRef = useButtonKeys<HTMLDivElement>();

  //#region lesson style
  const muiTheme = useTheme();
  const { rc5Theme } = useCoursePresentation();
  const resolvedThemeCSS = resolveLessonThemeCSS(rc5Theme);
  const blockPadding = resolveBlockPadding(resolvedThemeCSS);
  const {
    backgroundColor,
    colorPickerAnchor,
    openPickerAt,
    pendingColor,
    pendingColorRef,
    setBackgroundColor,
    setColorPickerAnchor,
    setOverrideColor,
    setPendingColorAndRef,
  } = useBackgroundColors(mdastNode?.attributes?.['backgroundColor'] ?? '');

  const skipNextCloseRebuildRef = useRef(false);
  const [sxProps, setSxProps] = useState<SxProps>({});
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
  //#endregion

  /**
   * Current preset
   */
  const currentPreset = useMemo(() => {
    return mdastNode?.attributes?.preset
      ? findMatchingQuotePreset(mdastNode?.attributes?.preset) ||
          QUOTE_PRESETS[0]
      : QUOTE_PRESETS[0];
  }, [mdastNode?.attributes?.preset]);

  /** The first quote, which text can come before. The settings hold its photo.
   * FUTURE handle multiple quotes in the container
   */
  const quoteIndex = mdastNode.children.findIndex(
    (child) => child.name === 'quoteContent',
  );
  const currentAvatar = mdastNode.children[quoteIndex]?.attributes?.avatar;

  // Undo can bring a quote back in the list before it is back in the block, so
  // the photo of a removed quote is kept.
  const photos = useRef(new Map<string, string | undefined>()).current;
  mdastNode.children.forEach(({ attributes, data }) => {
    if (data?.quoteKey) photos.set(data.quoteKey, attributes?.avatar);
  });

  /**
   * Reverts changes and closes modal
   */
  const handleCancel = () => {
    setIsConfiguring(false);
  };

  /**
   * Saves preset to this container node, and the avatar to the quote in it
   */
  const handleApply = useCallback(
    async (newPreset: QuotePreset, newAvatar: string) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      setIsConfiguring(false);

      // Update preset AND write avatar into child node atomically
      // Problems arise when you attempt to edit parent and then sequentially update child
      // Particularly when using nested lexical editors
      updateMdastNode({
        ...mdastNode,
        attributes: {
          ...mdastNode.attributes,
          preset: newPreset.id,
        },
        children: mdastNode.children.map((child, i) =>
          i === quoteIndex && newAvatar !== (currentAvatar ?? '')
            ? {
                ...child,
                attributes: { ...child.attributes, avatar: newAvatar },
              }
            : child,
        ) as any,
      });
    },
    [currentAvatar, mdastNode, quoteIndex, updateMdastNode],
  );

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
   * Opens the settings modal
   */
  const handleConfigure = useCallback(() => {
    setIsConfiguring(true);
  }, [isConfiguring]);

  /**
   * Sync styles and backgroundColor when mdastNode changes
   */
  useEffect(() => {
    if (mdastNode.attributes?.['style']) {
      try {
        const theSx = parseStyleString(mdastNode.attributes['style']);
        setSxProps(theSx);
      } catch (e) {
        // no styles applied
      }
    }

    const bgColor = mdastNode?.attributes?.backgroundColor ?? '';
    setOverrideColor(bgColor);
  }, [mdastNode]);

  return (
    <>
      <Box
        data-testid="directive-quotes"
        {...(backgroundColor ? { 'data-bgcolor': 'true' } : {})}
        sx={{
          position: 'relative',
          container: 'card / inline-size',
          padding: 0,
          ...outerSx,
          ...sxProps,
          margin: 0,
        }}
        role="quotes"
        aria-label="Quotes Container"
      >
        {!isPlayback && !readOnly && (
          <div ref={headerRef}>
            <BlockHeader
              corner
              title="Quote"
              after={{ parentEditor, lexicalNode }}
              backgroundColor={backgroundColor}
              onBackground={openPickerAt}
              actions={
                <ToolbarButton
                  size="small"
                  iconOnly
                  Icon={Quote}
                  label="Edit Quotes Layout"
                  onClick={handleConfigure}
                >
                  Edit layout
                </ToolbarButton>
              }
            />
          </div>
        )}
        {/* Inner content box */}
        <Box
          sx={{
            width: '100%',
            boxSizing: 'border-box',
            border: 1,
            borderColor: 'divider',
            borderRadius: 1.5,
            boxShadow: 2,
            backgroundColor: (theme) => `${theme.palette.background.paper}`,
            paddingTop: blockPadding,
            paddingBottom: blockPadding,
            ...(currentPreset.id === '4' && {
              backgroundColor: 'var(--rc-outline)',
              boxShadow: 'none',
              padding: blockLayout.quote.padding,
              '& [data-lexical-editor]': { padding: 0 },
            }),
            ...(!isPlayback && !readOnly && blockLayout.cornerSpace),
          }}
        >
          <Box
            sx={{
              backgroundColor: (theme) =>
                currentPreset.id === '4'
                  ? 'transparent'
                  : `${alpha(theme.palette.background.default, muiTheme.palette.mode === 'light' ? 0 : 0.5)}`,
            }}
          >
            <QuotesContextProvider
              preset={currentPreset.id}
              avatar={currentAvatar}
              photos={photos}
            >
              <RC5NestedLexicalEditor<ContainerDirective>
                ownsBlock
                block={true}
                getContent={(node) => node.children}
                getUpdatedMdastNode={(node, children: any) => ({
                  ...node,
                  children,
                })}
                contentEditableProps={{ 'aria-label': 'Quote layout sections' }}
              />
            </QuotesContextProvider>
          </Box>
        </Box>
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

      {isConfiguring && (
        <QuotesSettings
          currentAvatar={currentAvatar}
          currentPreset={currentPreset}
          handleCancel={handleCancel}
          handleSubmit={handleApply}
        />
      )}
    </>
  );
};
