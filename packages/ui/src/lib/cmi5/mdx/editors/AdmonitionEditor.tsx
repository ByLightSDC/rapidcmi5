import {
  DirectiveEditorProps,
  editorInFocus$,
  syntaxExtensions$,
  useCellValues,
  useLexicalNodeRemove,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';
import { ContainerDirective } from 'mdast-util-directive';

import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  IconButton,
  Popover,
  SxProps,
  Tooltip,
  useTheme,
  alpha,
} from '@mui/material';
import { ChevronDown, Palette, Pencil } from 'lucide-react';
import {
  calloutColors,
  calloutLayout as layout,
} from '../../../styles/theme/callouts';
import { surfaceMode } from '../../../styles/theme/adapters';
import { controlSizes } from '../../../styles/theme/controls';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useInlineMarkdown } from '../plugins/shared/inlineToMarkdown';

import {
  calloutKinds,
  getAdmonitionColor,
  getAdmonitionIcon,
} from '../../markdown/components/AdmonitionStyles';

import { AdmonitionTypeButton } from './AdmonitionTypeButton';
import {
  BLOCK_TOOLS_ROOM,
  BlockTools,
  NarrowBlockToolsRow,
} from '../components/BlockTools';
import DeleteIconButton from '../components/DeleteIconButton';
import InsertLineReturnButton from '../components/InsertLineReturnButton';
import { AdmonitionTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import { SelectorMainUi } from '../../../inputs/selectors/selectors';
import { editorInPlayback$ } from '../state/vars';
import { useCoursePresentation } from '../contexts/PresentationContext';
import {
  resolveLessonThemeCSS,
  resolveBlockMaxWidth,
} from '../../../styles/lessonThemeStyles';
import { useGutterRight } from '../plugins/shared/useGutterRight';
import { BlockAppearanceForm } from '../plugins/shared/BlockAppearanceForm';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { ColorSelectionPopover } from '../../../colors/ColorSelectionPopover';
import { SHAPE_PRESET_COLORS } from '../constants/colors';
import { useBackgroundColors } from '../../../hooks/useBackgroundColors';
import { BackgroundColorTrigger } from '../../../colors/BackgroundColorTrigger';
import { RC5NestedLexicalEditor } from '../plugins/shared/RC5NestedLexicalEditor';

/**
 * AdmonitionEditor
 * @param param0
 * @returns
 */
export const AdmonitionEditor: React.FC<DirectiveEditorProps> = ({
  lexicalNode,
  mdastNode,
  parentEditor,
  descriptor,
}) => {
  const muiTheme = useTheme();
  const { rc5Theme } = useCoursePresentation();
  const resolvedThemeCSS = resolveLessonThemeCSS(rc5Theme);
  const blockPadding = resolvedThemeCSS
    ? (resolvedThemeCSS.blockPadding ?? '0px')
    : '32px';

  //REF const markdownSourceEditorValue = useCellValue(markdownSourceEditorValue$);
  const [defaultCollapseSel, setDefaultCollapseSel] = useState<
    string | undefined
  >(undefined);
  const removeNode = useLexicalNodeRemove();
  const updateMdastNode = useMdastNodeUpdater();
  const [isCollapsible, setIsCollapsible] = useState(false);

  const [configureAnchor, setConfigureAnchor] =
    useState<HTMLButtonElement | null>(null);
  const [isFocused, setIsFocused] = useState(false); //editor focused
  const [isPlaceholderAllowed, setIsPlaceholderAllowed] = useState(false); //editor focused

  const [isOpen, setIsOpen] = useState(true);
  const adType =
    Object.values(AdmonitionTypeEnum).find((type) => type === mdastNode.name) ??
    AdmonitionTypeEnum.note;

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
  >(mdastNode?.attributes?.['contentWidth'] as ContentWidthEnum | undefined);
  const [blockAppearanceOpen, setBlockAppearanceOpen] = useState(false);
  const blockMaxWidth = resolveBlockMaxWidth(contentWidth);
  const { containerRef, menuRight } = useGutterRight(
    resolvedThemeCSS,
    blockMaxWidth,
  );

  const [syntaxExtensions] = useCellValues(syntaxExtensions$);
  const mode = muiTheme.palette.mode;
  const severity = getAdmonitionColor(adType);
  const custom =
    severity === 'inherit'
      ? adType === AdmonitionTypeEnum.quote &&
        rc5Theme?.[mode]?.palette?.text?.secondary
      : rc5Theme?.[mode]?.palette?.[severity]?.main;
  const accent = typeof custom === 'string' && custom ? custom : undefined;

  let attCollapse: string | undefined | null = undefined;
  if (mdastNode?.attributes) {
    if (
      Object.prototype.hasOwnProperty.call(mdastNode?.attributes, 'collapse')
    ) {
      attCollapse = mdastNode?.attributes['collapse'];
    }
  }

  const [editorInFocus, isPlayback] = useCellValues(
    editorInFocus$,
    editorInPlayback$,
  );
  const toneMode = isPlayback
    ? surfaceMode(muiTheme.palette.background.default, mode)
    : mode;
  const tone = calloutColors[toneMode][calloutKinds[adType].tint];

  /**
   * Stores expanded state in local state
   */
  const onAccordionChange = useCallback(() => {
    setIsOpen(!isOpen);
  }, [isOpen]);

  /**
   * delete mdast node
   */
  const onDelete = useCallback(
    (e?: React.MouseEvent<HTMLButtonElement>) => {
      e?.stopPropagation();
      removeNode();
    },
    [removeNode],
  );

  const getTitle = (attributes?: any) => {
    if (
      attributes &&
      Object.prototype.hasOwnProperty.call(attributes, 'title')
    ) {
      const val = attributes['title'];
      return val || '';
    }
    return 'Title Goes Here';
  };
  const savedTitle = getTitle(mdastNode.attributes);
  const [title, setTitle] = useState<string>(savedTitle);
  const titleField = useInlineMarkdown(savedTitle, syntaxExtensions);

  /**
   * update mdast node attributes when local state changes
   */
  const onSelectCollapsible = useCallback(
    (collapsible: string) => {
      const theAttributes = { ...mdastNode.attributes };
      switch (collapsible) {
        case 'Collapse Start Open':
          theAttributes['collapse'] = 'open';
          break;
        case 'Collapse Start Closed':
          theAttributes['collapse'] = 'closed';
          break;
        case 'No Collapse':
          delete theAttributes['collapse'];
          break;
        default:
          return;
      }
      setDefaultCollapseSel(collapsible);
      updateMdastNode({
        ...mdastNode,
        attributes: theAttributes,
      });
      setConfigureAnchor(null);
    },
    [mdastNode, updateMdastNode],
  );

  /**
   * Rebuilds the admonition node with a new background color.
   */
  /**
   * Sets local state from mdast attributes
   */
  useEffect(() => {
    if (attCollapse) {
      const isOpen = attCollapse;
      setIsCollapsible(true);
      setIsOpen(isOpen === 'open' ? true : false);
      setDefaultCollapseSel(
        isOpen === 'open' ? 'Collapse Start Open' : 'Collapse Start Closed',
      );
    } else {
      setIsOpen(true);
      setIsCollapsible(false);
      setDefaultCollapseSel('No Collapse');
    }
  }, [attCollapse, setIsOpen]);

  /**
   * UE Sets title
   */
  useEffect(() => {
    if (
      mdastNode?.attributes &&
      Object.prototype.hasOwnProperty.call(mdastNode.attributes, 'title')
    ) {
      const val = mdastNode.attributes['title'];
      if (val) {
        setTitle(val);
      }
    }
  }, [mdastNode?.attributes, title]);

  /**
   * UE sets a flag if this editor is focused
   * If focused, set a flag that allows UI to display placeholder text so user can find cursor input location
   */
  useEffect(() => {
    let editorIsFocused = false;
    if (
      editorInFocus &&
      editorInFocus?.rootNode?.getKey() === lexicalNode.getKey()
    ) {
      editorIsFocused = true;
      setIsPlaceholderAllowed(false);
    } else {
      setIsPlaceholderAllowed(true);
    }
    setIsFocused(editorIsFocused);
  }, [editorInFocus, lexicalNode]);

  // Sync backgroundColor and contentWidth from mdastNode
  useEffect(() => {
    const bgColor = mdastNode?.attributes?.['backgroundColor'] ?? '';
    setOverrideColor(bgColor);
    setContentWidth(
      mdastNode?.attributes?.['contentWidth'] as ContentWidthEnum | undefined,
    );
  }, [mdastNode]);

  const outerSx: SxProps = backgroundColor
    ? {
        boxShadow: `0 0 0 100vmax ${backgroundColor}`,
        clipPath: `inset(0 -100vmax 0)`,
        backgroundColor,
        paddingTop: blockPadding,
        paddingBottom: blockPadding,
      }
    : {};

  const expandIcon = isCollapsible ? (
    <ChevronDown size={layout.icon} color={accent ?? tone.ink} />
  ) : undefined;

  const isConfigureOpen = Boolean(configureAnchor);

  return (
    <Box
      ref={containerRef}
      {...(backgroundColor ? { 'data-bgcolor': 'true' } : {})}
      {...(contentWidth !== undefined ? { 'data-block-override': 'true' } : {})}
      {...(contentWidth !== undefined
        ? {
            style: {
              '--block-max-width': blockMaxWidth ?? 'none',
            } as React.CSSProperties,
          }
        : {})}
      sx={{
        margin: 0,
        padding: 0,
        position: 'relative',
        ...outerSx,
      }}
    >
      {!isPlayback && <NarrowBlockToolsRow />}
      <Box
        sx={{
          position: 'relative',
          width: '100%',
          // Space above and below, so two callouts in a row do not touch.
          paddingBlock: `${layout.separation}px`,
          ...(blockMaxWidth
            ? {
                maxWidth: blockMaxWidth,
                marginLeft: 'auto',
                marginRight: 'auto',
              }
            : {}),
        }}
      >
        <AdmonitionTypeButton
          lexicalNode={lexicalNode}
          mdastNode={mdastNode}
          parentEditor={parentEditor}
        />
        <Accordion
          expanded={isCollapsible ? isOpen : true}
          onChange={onAccordionChange}
          variant="outlined"
          sx={{
            border: 0,
            borderInlineStart: `${layout.edge}px solid ${accent ?? tone.edge}`,
            // The author's colour is the band around the callout. The text keeps
            // the tint that it is readable on.
            backgroundColor:
              accent && !backgroundColor ? alpha(accent, 0.1) : tone.background,
            backgroundImage: 'none',
            overflow: 'hidden',
            margin: 0,
            '&.MuiPaper-rounded': { borderRadius: layout.radius },
            '& [aria-label="Admonition Content"], & [aria-label="Admonition Title"]':
              {
                padding: 0,
                '--basePageBg': 'transparent',
              },
          }}
        >
          <AccordionSummary
            expandIcon={expandIcon}
            className="admonition-header"
            sx={{
              fontSize: layout.text,
              fontWeight: 'var(--rc-heading-weight)',
              lineHeight: layout.leading,
              color:
                toneMode === mode
                  ? 'var(--rc-heading)'
                  : muiTheme.palette.text.primary,
              paddingInline: `${layout.inset}px`,
              paddingTop: `${layout.block}px`,
              paddingBottom: isCollapsible && !isOpen ? `${layout.block}px` : 0,
              '&&, &&.Mui-expanded': {
                minHeight: isCollapsible ? controlSizes.touch : 0,
              },
              '& .MuiAccordionSummary-expandIconWrapper': {
                marginInlineStart: `${layout.gap}px`,
              },
              '&& .MuiAccordionSummary-content, && .MuiAccordionSummary-content.Mui-expanded':
                {
                  margin: 0,
                  gap: `${layout.gap}px`,
                  alignItems: 'flex-start',
                  '& > svg': { flex: 'none', height: `${layout.leading}em` },
                  // An author needs room to click an empty title, and whole
                  // words keep clear of the next column.
                  '& > div': { minWidth: isPlayback ? 0 : 'min-content' },
                  ...(!isPlayback && {
                    '& [aria-label="Admonition Title"]': {
                      minWidth: controlSizes.touch,
                      minHeight: `${layout.leading}em`,
                    },
                  }),
                  ...(!isPlayback && { flexGrow: 0 }),
                },
              ...(!isPlayback && {
                justifyContent: 'flex-start',
                paddingRight: BLOCK_TOOLS_ROOM,
              }),
              zIndex: 100,
            }}
          >
            {getAdmonitionIcon(adType, accent ?? tone.ink)}
            <div
              onKeyDownCapture={(event) => {
                // The field would type a tab. Without it the browser goes back
                // to the title row, and from there to the button of the type.
                if (event.key === 'Tab' && event.shiftKey) {
                  event.stopPropagation();
                }
              }}
            >
              <RC5NestedLexicalEditor<ContainerDirective>
                ownsBlock
                singleLine
                getContent={(node) =>
                  titleField.getContent(getTitle(node.attributes))
                }
                name="title"
                getUpdatedMdastNode={(node, paragraphChildren, refuse) => {
                  const titleStr = titleField.serialize(
                    paragraphChildren,
                    refuse,
                  );
                  if (
                    titleStr === undefined ||
                    titleStr === getTitle(node.attributes)
                  ) {
                    return node;
                  }

                  setTitle(titleStr);

                  return {
                    ...node,
                    attributes: {
                      ...node.attributes,
                      title: titleStr,
                    },
                  };
                }}
                contentEditableProps={{
                  'aria-label': 'Admonition Title',
                }}
              />
              {titleField.error && (
                <Alert severity="error">{titleField.error}</Alert>
              )}
            </div>
          </AccordionSummary>

          <AccordionDetails
            sx={{
              padding: `${layout.edge}px ${layout.inset}px ${layout.block}px`,
              paddingInlineStart: `${layout.inset + layout.icon + layout.gap}px`,
            }}
          >
            <RC5NestedLexicalEditor<ContainerDirective>
              ownsBlock
              block={true}
              getContent={(node) => {
                return node.children;
              }}
              name="content"
              getUpdatedMdastNode={(mdastNode, containerChildren: any) => {
                return { ...mdastNode, children: containerChildren };
              }}
              contentEditableProps={{
                'aria-label': 'Admonition Content',
              }}
            />
          </AccordionDetails>
        </Accordion>
      </Box>

      {/* Gutter buttons — absolutely positioned outside decorator at S/M, inside at L/None */}
      {!isPlayback && (
        <BlockTools
          sx={{
            // Level with the title row, which starts 6 pixels below the block.
            top: backgroundColor ? `calc(${blockPadding} + 12px)` : '12px',
            right: `calc(${menuRight} + 6px)`,
            // In a narrow cell these lie over the button of the type, at 101.
            zIndex: 102,
          }}
        >
          <Tooltip title="Edit Settings">
            <IconButton
              onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                e.stopPropagation();
                setConfigureAnchor(e.currentTarget);
              }}
            >
              <Pencil size={controlSizes.icon} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Block Appearance">
            <IconButton
              onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                e.stopPropagation();
                setBlockAppearanceOpen(true);
              }}
              size="small"
            >
              <Palette size={controlSizes.smallIcon} />
            </IconButton>
          </Tooltip>
          <BackgroundColorTrigger
            currentColor={backgroundColor ? { color: pendingColor } : undefined}
            onTrigger={openPicker}
          />
          <InsertLineReturnButton
            parentEditor={parentEditor}
            lexicalNode={lexicalNode}
          />
          <DeleteIconButton onDelete={onDelete} />
        </BlockTools>
      )}

      {/* Options Popover */}
      <Popover
        open={isConfigureOpen}
        anchorEl={configureAnchor}
        onClose={() => {
          setConfigureAnchor(null);
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <SelectorMainUi
          defaultValue={defaultCollapseSel}
          key="select-collapse"
          isTransient={false}
          listItemProps={{
            color: 'primary',
            fontSize: 'small',
            fontWeight: 'lighter',
          }}
          options={[
            'Collapse Start Open',
            'Collapse Start Closed',
            'No Collapse',
          ]}
          sxProps={{ minWidth: '120px', height: '30px' }}
          isFormStyle={false}
          onSelect={onSelectCollapsible}
        />
      </Popover>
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
                const attrs = {
                  ...(mdastNode.attributes as Record<string, string>),
                };
                if (latest) {
                  attrs['backgroundColor'] = latest;
                } else {
                  delete attrs['backgroundColor'];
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
        onClear={() => {
          setColorPickerAnchor(null);
          skipNextCloseRebuildRef.current = true;
          setOverrideColor('');
          parentEditor.update(
            () => {
              const attrs = {
                ...(mdastNode.attributes as Record<string, string>),
              };
              delete attrs['backgroundColor'];
              lexicalNode.setMdastNode({ ...mdastNode, attributes: attrs });
            },
            { discrete: true },
          );
        }}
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
              const attrs = {
                ...(mdastNode.attributes as Record<string, string>),
              };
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
    </Box>
  );
};
