import {
  DirectiveEditorProps,
  readOnly$,
  syntaxExtensions$,
  useCellValues,
} from '@mdxeditor/editor';
import type { BlockContent, DefinitionContent } from 'mdast';
import { ContainerDirective } from 'mdast-util-directive';
import {
  CSSProperties,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import {
  Box,
  IconButton,
  SxProps,
  Tab,
  Tabs,
  Tooltip,
  useTheme,
} from '@mui/material';

/** Icons */
import DeleteIconButton from '../../components/DeleteIconButton';
import PaletteIcon from '@mui/icons-material/Palette';
import InsertLineReturnButton from '../../components/InsertLineReturnButton';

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
import { useGutterRight } from '../shared/useGutterRight';
import { BlockAppearanceForm } from '../shared/BlockAppearanceForm';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { getDirectiveBlockShadow } from '../../../../styles/directiveStyles';
import { ColorSelectionPopover } from '../../../../colors/ColorSelectionPopover';
import { SHAPE_PRESET_COLORS } from '../../constants/colors';
import { DIRECTIVE_INNER_BOX_SHADOW } from '../../constants/directiveLayout';
import { BackgroundColorTrigger } from '../../../../colors/BackgroundColorTrigger';
import { useBackgroundColors } from '../../../../hooks/useBackgroundColors';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { SectionBar } from '../shared/SectionBar';
import { useButtonKeys } from '../shared/useButtonKeys';
import { useOpenSection } from '../shared/useSections';

/** Tells a tab from other content that the source of a slide can put between tabs. */
const isTab = (item: BlockContent | DefinitionContent) =>
  (item.type === 'containerDirective' || item.type === 'leafDirective') &&
  item.name === 'tabContent';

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
  const tabsRef = useButtonKeys<HTMLDivElement>();

  const [sxProps, setSxProps] = useState<SxProps>({});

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
  const [contentWidth, setContentWidth] = useState<
    ContentWidthEnum | undefined
  >(mdastNode?.attributes.contentWidth);
  const [blockAppearanceOpen, setBlockAppearanceOpen] = useState(false);
  // Ref so onClose always sees the latest pendingColor regardless of closure staleness.
  // const pendingColorRef = useRef(pendingColor);
  const blockMaxWidth = resolveBlockMaxWidth(contentWidth);
  const { containerRef, gutterRef, menuRight } = useGutterRight(
    resolvedThemeCSS,
    blockMaxWidth,
  );
  // Set to true when handleClearColor already rebuilt, so onClose skips its rebuild.
  const skipNextCloseRebuildRef = useRef(false);
  const [isPlayback, readOnly, syntaxExtensions] = useCellValues(
    editorInPlayback$,
    readOnly$,
    syntaxExtensions$,
  );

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

  const dropShadow = getDirectiveBlockShadow(muiTheme);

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
    : {
        boxShadow: dropShadow,
        ...widthOverrideSx,
      };

  /**
   * Render Tabs and Nested Content
   */
  return (
    <>
      <Box
        data-testid="directive-tabs"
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
        {/* Inner content box — at L/None width, paddingRight reserves space for the inside-positioned buttons */}
        <Box sx={{ width: '100%', ...innerSx }}>
          <Box ref={tabsRef}>
            <Tabs
              variant="fullWidth"
              sx={{ width: '100%' }}
              value={tab}
              onChange={handleTabChange}
              aria-label="Content Tabs"
              textColor="secondary"
              indicatorColor="primary"
            >
              {mdastNode.children.map((item, index) =>
                isTab(item) ? (
                  <Tab
                    sx={{ borderRadius: 0 }}
                    label={
                      item.attributes?.title || (isPlayback ? '' : 'Untitled')
                    }
                    {...a11yProps(index)}
                    key={index}
                  />
                ) : null,
              )}
            </Tabs>
            {!isPlayback &&
              !readOnly &&
              tabCount > 0 &&
              mdastNode.children.every(isTab) && (
                <SectionBar
                  lexicalNode={lexicalNode}
                  parentEditor={parentEditor}
                  noun="tab"
                  index={tab}
                  count={tabCount}
                  name={mdastNode.children[tab].attributes?.title ?? ''}
                  newSection={DEFAULT_TAB}
                  focusSection={focusOpenTab}
                />
              )}
          </Box>

          <TabsContext.Provider value={{ tab, idPrefix }}>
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
              }}
            />
          </TabsContext.Provider>
        </Box>

        {/* Gutter buttons — absolutely positioned to the right of the decorator */}
        {!isPlayback && (
          <Box
            ref={gutterRef}
            sx={{
              backgroundColor: muiTheme.palette.background.paper,
              display: 'flex',
              position: 'absolute',
              top: backgroundColor ? blockPadding : 0,
              right: menuRight,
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
          </Box>
        )}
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
