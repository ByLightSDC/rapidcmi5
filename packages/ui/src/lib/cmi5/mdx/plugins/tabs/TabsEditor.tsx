import { blockLayout } from '../../../../styles/theme/blocks';
import {
  DirectiveEditorProps,
  readOnly$,
  useCellValues,
} from '@mdxeditor/editor';
import { ContainerDirective } from 'mdast-util-directive';
import {
  CSSProperties,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { Box, SxProps, Tab, Tabs, useTheme } from '@mui/material';

import {
  BlockHeader,
  type BlockHeaderProps,
} from '../../components/BlockHeader';
import { TabsContext } from './TabsContext';
import { TabDirectiveNode } from './types';

import { DEFAULT_TAB } from './constants';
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
import { DIRECTIVE_INNER_BOX_SHADOW } from '../../constants/directiveLayout';
import { useBackgroundColors } from '../../../../hooks/useBackgroundColors';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { SectionBar } from '../shared/SectionBar';
import { useButtonKeys } from '../shared/useButtonKeys';
import { isSection, Sections, useOpenSection } from '../shared/useSections';

const isTab = (item: Sections[number]) => isSection(item, 'tabContent');

/**
 * Tabs Editor for tabs directive
 * @param param0
 * @returns
 */
export const TabsEditor: React.FC<DirectiveEditorProps<TabDirectiveNode>> = ({
  lexicalNode,
  mdastNode,
  parentEditor,
}) => {
  const muiTheme = useTheme();
  const { rc5Theme } = useCoursePresentation();
  const resolvedThemeCSS = resolveLessonThemeCSS(rc5Theme);
  // When a theme is set but padding is None, resolvedThemeCSS.blockPadding is null — use 0.
  // When no theme is set at all (resolvedThemeCSS is null), default to M (32px).
  const blockPadding = resolvedThemeCSS
    ? (resolvedThemeCSS.blockPadding ?? '0px')
    : '32px';
  const [openTab, setOpenTab] = useOpenSection({ lexicalNode, parentEditor });
  const tabCount = mdastNode.children.length;
  // The open tab can also be deleted as a part of the text around it.
  const tab = Math.min(openTab, Math.max(tabCount - 1, 0));
  const idPrefix = useId();
  const [alignmentSlot, setAlignmentSlot] = useState<HTMLDivElement | null>(
    null,
  );
  const tabsRef = useButtonKeys<HTMLDivElement>();

  const [sxProps, setSxProps] = useState<SxProps>({});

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
  const [contentWidth, setContentWidth] = useState<
    ContentWidthEnum | undefined
  >(mdastNode?.attributes.contentWidth);
  const [blockAppearanceOpen, setBlockAppearanceOpen] = useState(false);
  // Ref so onClose always sees the latest pendingColor regardless of closure staleness.
  // const pendingColorRef = useRef(pendingColor);
  const blockMaxWidth = resolveBlockMaxWidth(contentWidth);
  // Set to true when handleClearColor already rebuilt, so onClose skips its rebuild.
  const skipNextCloseRebuildRef = useRef(false);
  const [isPlayback, readOnly] = useCellValues(editorInPlayback$, readOnly$);

  /**
   * Accessibility params
   * @param index
   * @returns
   */
  const a11yProps = (index: number) => {
    return {
      id: `${idPrefix}-tab-${index}`,
      'aria-controls': `${idPrefix}-tabpanel-${index}`,
    };
  };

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
   * Handle Change Tab
   */
  const handleTabChange = (event: React.SyntheticEvent, newValue: number) => {
    setOpenTab(newValue);
  };

  const focusOpenTab = useCallback(() => {
    tabsRef.current
      ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      ?.focus();
  }, [tabsRef]);

  /**
   * Syncs style and backgroundColor from mdastNode on change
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
    const bgColor = mdastNode.attributes.backgroundColor ?? '';
    setOverrideColor(bgColor);
    setContentWidth(mdastNode.attributes.contentWidth);
  }, [tab, mdastNode]);

  // Outer box: full-width background color band when backgroundColor is set.
  // paddingTop provides the colored space above the content (safe, layout-based).
  // clipPath 0 top avoids overdrawing elements above; negative bottom absorbs the
  // trailing <p>'s margin-top so the band fills flush to the next block.
  const outerSx: SxProps = backgroundColor
    ? {
        boxShadow: `0 0 0 100vmax ${backgroundColor}`,
        clipPath: `inset(0 -100vmax 0)`,
        backgroundColor,
        paddingTop: blockPadding,
        paddingBottom: blockPadding,
      }
    : {};

  // Inner box: fills all available width (lesson content width applies to text
  // inside via lesson theme CSS, not to this container). Page background color
  // creates the visual separation from the outer colored band.
  // When a block-level contentWidth is explicitly set, apply it here so the content
  // is narrowed while the outer color band still spans full width.
  const widthOverrideSx: SxProps = blockMaxWidth
    ? { maxWidth: blockMaxWidth, marginLeft: 'auto', marginRight: 'auto' }
    : {};
  const innerSx: SxProps = backgroundColor
    ? {
        backgroundColor: muiTheme.palette.background.paper,
        boxShadow: DIRECTIVE_INNER_BOX_SHADOW,
        ...widthOverrideSx,
      }
    : widthOverrideSx;

  const header: BlockHeaderProps = {
    title: 'Tabs',
    after: { parentEditor, lexicalNode },
    backgroundColor,
    onBackground: openPickerAt,
    onOpen: () => setBlockAppearanceOpen(true),
  };
  const strip = (
    <Tabs
      sx={{
        width: '100%',
        minHeight: 0,
        ...(isPlayback || readOnly
          ? { borderBottom: 'var(--rc-learner-rule)' }
          : {}),
        // Tabs that do not fit go to a next row. The open tab draws its
        // own line, because the moving one stays below the last row. That
        // one keeps its place in the layout, or the slide stops
        // answering when a tab is added to tabs in another block.
        '& .MuiTabs-flexContainer': {
          flexWrap: 'wrap',
          gap: blockLayout.tabGap,
        },
        '& .MuiTabs-indicator': {
          backgroundColor: 'transparent',
          pointerEvents: 'none',
        },
      }}
      value={tab}
      onChange={handleTabChange}
      aria-label="Content Tabs"
    >
      {mdastNode.children.map((item, index) =>
        isTab(item) ? (
          <Tab
            sx={{
              // A long title wraps in a narrow block.
              ...blockLayout.tabLabel,
              ...(isPlayback && { letterSpacing: 'inherit' }),
              maxWidth: blockLayout.tabWidth,
              padding: blockLayout.tabInset,
              border: 0,
              borderBottom: blockLayout.tabUnderline,
              borderRadius: blockLayout.tabRadius,
              color: 'text.secondary',
              backgroundColor: 'transparent',
              '&.Mui-selected': {
                color: 'primary.main',
                backgroundColor: 'action.hover',
                borderBottomColor: 'primary.main',
              },
            }}
            label={item.attributes?.title || (isPlayback ? '' : 'Untitled')}
            {...a11yProps(index)}
            key={index}
          />
        ) : null,
      )}
    </Tabs>
  );
  return (
    <>
      <Box
        data-testid="directive-tabs"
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
        <Box
          sx={{
            width: '100%',
            ...innerSx,
            '&:not(:focus-within) [data-rc-tab-alignment]': {
              visibility: 'hidden',
            },
          }}
        >
          <Box ref={tabsRef}>
            {isPlayback || readOnly ? (
              strip
            ) : tabCount > 0 && mdastNode.children.every(isTab) ? (
              <SectionBar
                header={header}
                titleActions={
                  <Box
                    data-rc-tab-alignment=""
                    ref={setAlignmentSlot}
                    sx={{ display: 'flex', flexWrap: 'wrap' }}
                  />
                }
                lexicalNode={lexicalNode}
                parentEditor={parentEditor}
                noun="tab"
                index={tab}
                count={tabCount}
                name={mdastNode.children[tab].attributes?.title ?? ''}
                newSection={DEFAULT_TAB}
                focusSection={focusOpenTab}
              >
                {strip}
              </SectionBar>
            ) : (
              <>
                <BlockHeader {...header} />
                {strip}
              </>
            )}
          </Box>

          <TabsContext.Provider value={{ tab, idPrefix, alignmentSlot }}>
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
              contentEditableProps={{
                'aria-label': 'Tabs content',
                style: isPlayback ? undefined : { paddingInline: 0 },
              }}
            />
          </TabsContext.Provider>
        </Box>
      </Box>

      {/* Background Color Popover */}
      <ColorSelectionPopover
        anchorEl={colorPickerAnchor}
        onClose={() => {
          // onClose fires on both swatch selection and backdrop dismiss.
          // Use the ref (not state) so we always see the latest value even
          // when setPendingColor and onClose fire in the same React batch.
          // Skip if handleClearColor already rebuilt (None swatch path).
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
    </>
  );
};
