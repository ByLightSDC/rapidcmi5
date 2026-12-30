import { Plus, Columns2 } from 'lucide-react';
import { BlockHeader } from '../../components/BlockHeader';
import { ToolbarButton } from '../../../../inputs/buttons/ToolButton';
import { useReplaceBlock } from '../shared/useSections';
import { LayoutChooser, LayoutPreview } from '../shared/LayoutChooser';
import { useButtonKeys } from '../shared/useButtonKeys';
import {
  DirectiveEditorProps,
  readOnly$,
  useCellValues,
} from '@mdxeditor/editor';

import { ContainerDirective } from 'mdast-util-directive';
import { CSSProperties, useCallback, useEffect, useRef, useState } from 'react';

import { editorInPlayback$ } from '../../state/vars';
import ModalDialog from '../../../../modals/ModalDialog';
import { parseStyleString } from '../../../markdown/MarkDownParser';

import { Box, Alert, SxProps } from '@mui/material';

import { GridContainerDirectiveNode, GridPreset } from './types';
import { createGridCell, findMatchingPreset, GRID_PRESETS } from './constants';
import { blockLayout } from '../../../../styles/theme/blocks';
import { learnerLayout } from '../../../../styles/theme/learner';
import { GridContext } from './GridContext';
import { useCoursePresentation } from '../../contexts/PresentationContext';
import {
  resolveLessonThemeCSS,
  resolveBlockMaxWidth,
} from '../../../../styles/lessonThemeStyles';
import { BlockAppearanceForm } from '../shared/BlockAppearanceForm';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { ColorSelectionPopover } from '../../../../colors/ColorSelectionPopover';
import { SHAPE_PRESET_COLORS } from '../../constants/colors';
import { useBackgroundColors } from '../../../../hooks/useBackgroundColors';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';

/**
 * Grid Container Editor for grid layout directive.
 * Renders a grid container with settings modal for layout preset selection.
 * Supports backgroundColor band (box-shadow/clip-path) and gutter context buttons.
 */
export const GridContainerEditor: React.FC<
  DirectiveEditorProps<GridContainerDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const { rc5Theme } = useCoursePresentation();
  const resolvedThemeCSS = resolveLessonThemeCSS(rc5Theme);
  const blockPadding = resolvedThemeCSS
    ? (resolvedThemeCSS.blockPadding ?? '0px')
    : '32px';
  const [contentWidth, setContentWidth] = useState<
    ContentWidthEnum | undefined
  >(mdastNode?.attributes?.contentWidth);
  const [blockAppearanceOpen, setBlockAppearanceOpen] = useState(false);
  const blockMaxWidth = resolveBlockMaxWidth(contentWidth);
  const headerRef = useButtonKeys<HTMLDivElement>();
  const replace = useReplaceBlock({ lexicalNode, parentEditor });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [active, select] = useState(0);
  const [alignmentSlot, setAlignmentSlot] = useState<HTMLDivElement | null>(
    null,
  );
  const cells = mdastNode.children;
  const nextPreset = findMatchingPreset(cells.length + 1);

  const [sxProps, setSxProps] = useState<SxProps>({});
  const [isConfiguring, setIsConfiguring] = useState(false);
  const [isPlayback, readOnly] = useCellValues(editorInPlayback$, readOnly$);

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

  /**
   * Determine the current preset based on cell count
   */
  const currentPreset = findMatchingPreset(cells.length) ?? GRID_PRESETS[0];
  const [selectedPreset, setSelectedPreset] =
    useState<GridPreset>(currentPreset);

  const applyLayout = async (preset: GridPreset) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const failure = await replace((current) => {
      const previous = current.children;
      if (
        !previous.every(
          (child) =>
            child.type === 'containerDirective' && child.name === 'grid',
        )
      ) {
        throw new Error(
          'Move the text outside the columns before changing the layout.',
        );
      }
      const kept = previous.slice(0, preset.columns);
      const last = kept.at(-1);
      if (
        last?.type === 'containerDirective' &&
        previous.length > preset.columns
      ) {
        const merged = previous
          .slice(preset.columns)
          .flatMap((cell) =>
            cell.type === 'containerDirective' ? cell.children : [],
          );
        kept[kept.length - 1] = {
          ...last,
          children: [...last.children, { type: 'thematicBreak' }, ...merged],
        };
      }
      while (kept.length < preset.columns) kept.push(createGridCell());
      return { ...current, children: kept };
    });
    setBusy(false);
    if (failure) setError('The layout did not change. ' + failure.message);
    else setIsConfiguring(false);
  };
  const handleCancel = () => {
    setError(undefined);
    setIsConfiguring(false);
  };

  /**
   * Clears the background color
   */
  const handleClearColor = useCallback(() => {
    setColorPickerAnchor(null);
    pendingColorRef.current = '';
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
   * Sync form data, styles, and backgroundColor when mdastNode changes
   */
  useEffect(() => {
    if (mdastNode.attributes?.style) {
      try {
        const theSx = parseStyleString(mdastNode.attributes.style);
        setSxProps(theSx);
      } catch (e) {
        // no styles applied
      }
    }

    const bgColor = mdastNode?.attributes?.backgroundColor ?? '';
    setOverrideColor(bgColor);
    setContentWidth(mdastNode?.attributes?.contentWidth);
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

  const cards = mdastNode.attributes?.preset === 'cards';
  const header = !isPlayback && !readOnly && (
    <div ref={headerRef}>
      <BlockHeader
        title="Columns"
        after={{ parentEditor, lexicalNode }}
        backgroundColor={backgroundColor}
        onBackground={openPickerAt}
        onOpen={() => setBlockAppearanceOpen(true)}
        commands={[
          {
            id: 'layout',
            label: 'Edit Grid Layout',
            Icon: Columns2,
            onSelect: () => {
              setSelectedPreset(currentPreset);
              setIsConfiguring(true);
            },
          },
        ]}
        actions={
          <>
            <Box
              ref={setAlignmentSlot}
              data-grid-alignment=""
              sx={{ display: 'flex', flexWrap: 'wrap' }}
            />
            {nextPreset && (
              <ToolbarButton
                size="small"
                emphasized
                Icon={Plus}
                label="Add column"
                disabled={busy}
                onClick={() => applyLayout(nextPreset)}
              />
            )}
          </>
        }
      />
      {error && !isConfiguring && (
        <Alert severity="error" onClose={() => setError(undefined)}>
          {error}
        </Alert>
      )}
    </div>
  );
  return (
    <>
      <Box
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
          position: 'relative',
          padding: 0,
          ...outerSx,
          ...sxProps,
          margin: 0,
        }}
        role="grid"
        aria-label="Grid layout container"
      >
        {/* Inner content box */}
        <Box
          sx={{
            position: 'relative',
            width: '100%',
            padding: cards ? 0 : 1,
            '&:not(:focus-within) [data-grid-alignment]': {
              visibility: 'hidden',
            },
            borderRadius: 'var(--rc-panel-radius)',
            backgroundColor: cards ? 'transparent' : 'background.paper',
            '& [data-lexical-editor="true"]': {
              backgroundColor: 'transparent',
            },
            ...(blockMaxWidth
              ? {
                  maxWidth: blockMaxWidth,
                  marginLeft: 'auto',
                  marginRight: 'auto',
                }
              : {}),
          }}
        >
          {header && (
            <Box sx={{ mb: blockLayout.cards.headerGap }}>{header}</Box>
          )}
          <GridContext.Provider
            value={{ cards, alignmentSlot, active, select }}
          >
            <Box
              sx={{
                container: 'columns / inline-size',
                // Target the NestedLexicalEditor's wrapper div to apply grid layout
                '& > [data-lexical-editor="true"]': {
                  display: 'grid',
                  ...(cards && { padding: 0 }),
                  gridTemplateColumns: isPlayback
                    ? `repeat(${cells.length}, 1fr)`
                    : `repeat(${cells.length}, minmax(0, 1fr))`,
                  gap: cards ? blockLayout.cards.gap : 2,
                  [cards
                    ? learnerLayout.narrow.query
                    : blockLayout.narrowColumns]: {
                    gridTemplateColumns: 'minmax(0, 1fr)',
                  },
                },
              }}
            >
              <RC5NestedLexicalEditor<ContainerDirective>
                ownsBlock
                block={true}
                getContent={(node) => node.children}
                getUpdatedMdastNode={(node, children: any) => ({
                  ...node,
                  children,
                })}
                contentEditableProps={{ 'aria-label': 'Grid layout sections' }}
              />
            </Box>
          </GridContext.Provider>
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

      <BlockAppearanceForm
        blockKey={lexicalNode.getKey()}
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

      {isConfiguring && (
        <ModalDialog
          compact
          onDismiss={handleCancel}
          disableButtons={busy}
          title="Grid Layout Settings"
          inset
          buttons={['Cancel', 'Apply']}
          dialogProps={{
            open: true,
          }}
          handleAction={(index: number) => {
            if (index === 0) {
              return handleCancel();
            } else {
              return applyLayout(selectedPreset);
            }
          }}
        >
          <>
            <LayoutChooser
              presets={GRID_PRESETS}
              selected={selectedPreset}
              onSelect={setSelectedPreset}
              preview={(preset) => (
                <LayoutPreview aria-hidden>
                  {Array.from({ length: preset.columns }, (_, index) => (
                    <span key={index} />
                  ))}
                </LayoutPreview>
              )}
            />
            {error && <Alert severity="error">{error}</Alert>}
            {selectedPreset.columns < cells.length && (
              <Alert severity="warning">
                Content from columns {selectedPreset.columns + 1}–{cells.length}{' '}
                will be merged into column {selectedPreset.columns}.
              </Alert>
            )}
          </>
        </ModalDialog>
      )}
    </>
  );
};
