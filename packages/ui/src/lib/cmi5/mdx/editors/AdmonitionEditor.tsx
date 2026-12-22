import {
  activeEditor$,
  currentSelection$,
  DirectiveDescriptor,
  DirectiveEditorProps,
  editorInFocus$,
  NestedLexicalEditor,
  syntaxExtensions$,
  useCellValues,
  useLexicalNodeRemove,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';
import { LexicalEditor } from 'lexical';
import { ContainerDirective, Directives } from 'mdast-util-directive';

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
import PaletteIcon from '@mui/icons-material/Palette';
import WidthFullIcon from '@mui/icons-material/WidthFull';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import ExpandCircleDownIcon from '@mui/icons-material/ExpandCircleDown';
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useInlineMarkdown } from '../plugins/shared/inlineToMarkdown';
import { useNestedFieldCapture } from '../plugins/shared/useNestedFieldCapture';

import {
  getAdmonitionColor,
  getAdmonitionHexColor,
  getAdmonitionIcon,
  getSeverityHexBorderColor,
  getSeverityHexColor,
} from '../../markdown/components/AdmonitionStyles';

import { AdmonitionDirectiveNode } from './AdmonitionDirectiveDescriptor';
import DeleteIconButton from '../components/DeleteIconButton';
import InsertLineReturnButton from '../components/InsertLineReturnButton';
import { AdmonitionTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import { SelectorMainUi } from '../../../inputs/selectors/selectors';
import { debugLogError } from '../../../utility/logger';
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
import EditIcon from '@mui/icons-material/Edit';
import { BackgroundColorTrigger } from '../../../colors/BackgroundColorTrigger';

export declare interface AdmonitionDirectiveEditorProps<
  T extends Directives = Directives,
> {
  /**
   * The mdast directive node.
   */
  mdastNode: T;
  /**
   * The parent lexical editor - use this if you are dealing with the Lexical APIs.
   */
  parentEditor: LexicalEditor;
  /**
   * The Lexical directive node.
   */
  lexicalNode: AdmonitionDirectiveNode;
  /**
   * The descriptor that activated the editor
   */
  descriptor: DirectiveDescriptor;
}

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
  const [adHexColor, setAdHexColor] = useState<string>('');
  const [adSeverityHexColor, setAdSeverityHexColor] = useState<string>('');
  const [adSeverityHexBorderColor, setAdSeverityHexBorderColor] =
    useState<string>('');
  const [adType, setAdType] = useState<AdmonitionTypeEnum>(
    AdmonitionTypeEnum.note,
  );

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
  const [adColor, setAdColor] = useState<
    | 'info'
    | 'disabled'
    | 'action'
    | 'inherit'
    | 'success'
    | 'warning'
    | 'error'
    | 'primary'
    | 'secondary'
  >('info');

  //REF const themeSel = useSelector(themeColor);

  // A callout of one of the four status kinds takes its accent from the theme's
  // colour for that status, so it changes with the theme and with light or dark
  // mode. The fill is the same colour at one tenth strength.
  let statusAccent = '';
  if (
    adColor === 'info' ||
    adColor === 'success' ||
    adColor === 'warning' ||
    adColor === 'error'
  ) {
    statusAccent = muiTheme.palette[adColor].main;
  }
  const calloutBorderColor = statusAccent || adSeverityHexBorderColor;
  const calloutFillColor = statusAccent
    ? alpha(statusAccent, 0.1)
    : adSeverityHexColor || adHexColor || adColor;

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
  // The title and the content are fields of this block, which a capture of
  // the document passes to the parent editor even while they have focus.
  const titleCapture = useNestedFieldCapture<ContainerDirective>({
    lexicalNode,
    parentEditor,
    name: 'title',
    block: false,
    getUpdatedMdastNode: (node, paragraphChildren, refuse) => {
      const titleStr = titleField.serialize(paragraphChildren, refuse);
      if (titleStr === undefined || titleStr === title) {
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
    },
  });
  const contentCapture = useNestedFieldCapture<ContainerDirective>({
    lexicalNode,
    parentEditor,
    name: 'content',
    block: true,
    getUpdatedMdastNode: (mdastNode, containerChildren: any) => {
      return { ...mdastNode, children: containerChildren };
    },
  });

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
   * UE Sets color & icon info from name
   */
  useEffect(() => {
    //console.log('UE admon name', mdastNode.name);
    try {
      const adType: AdmonitionTypeEnum =
        AdmonitionTypeEnum[mdastNode.name as keyof typeof AdmonitionTypeEnum];
      setAdType(adType);
      const severityColor = getAdmonitionColor(adType);
      setAdColor(severityColor);
      setAdHexColor(getAdmonitionHexColor(adType));
      setAdSeverityHexColor(getSeverityHexColor(severityColor));
      setAdSeverityHexBorderColor(getSeverityHexBorderColor(severityColor));
    } catch (e: any) {
      debugLogError(e);
    }
  }, [mdastNode?.name]);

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

  const expandIcon = useMemo(() => {
    if (!isCollapsible) {
      return undefined;
    }
    if (adHexColor) {
      return (
        <div style={{ color: '#FFFFFFBF' }}>
          <ExpandCircleDownIcon color={adColor} />
        </div>
      );
    }

    return <ExpandCircleDownIcon color={adColor} />;
  }, [adHexColor, adColor, isCollapsible]);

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
      <Box
        sx={{
          width: '100%',
          // Space above and below, so two callouts in a row do not touch.
          paddingTop: '6px',
          paddingBottom: '6px',
          ...(blockMaxWidth
            ? {
                maxWidth: blockMaxWidth,
                marginLeft: 'auto',
                marginRight: 'auto',
              }
            : {}),
        }}
      >
        <Accordion
          expanded={isCollapsible ? isOpen : true}
          onChange={onAccordionChange}
          variant="outlined"
          sx={{
            // One tinted block with a coloured bar down the left edge, instead of a
            // bordered header box stacked on a bordered body box.
            borderColor: 'transparent',
            borderLeft: `3px solid ${calloutBorderColor}`,
            overflow: 'hidden',
            margin: 0,
            '&.MuiPaper-rounded': { borderRadius: '6px' },
          }}
        >
          <AccordionSummary
            expandIcon={expandIcon}
            className="admonition-header"
            sx={{
              fontSize: '16px',
              fontWeight: 600,
              backgroundColor: calloutFillColor,
              minHeight: '44px',
              '&.Mui-expanded': { minHeight: '44px' },
              '& .MuiAccordionSummary-content': { margin: '10px 0' },
              '& .MuiAccordionSummary-content.Mui-expanded': {
                margin: '10px 0',
              },
              zIndex: 100,
            }}
          >
            {getAdmonitionIcon(adType)}
            <div
              style={{
                // @ts-expect-error CSS custom properties are not part of the React style types.
                '--basePageBg': 'transparent',
              }}
            >
              <NestedLexicalEditor<ContainerDirective>
                getContent={titleField.getContent}
                getUpdatedMdastNode={titleCapture.track}
                contentEditableProps={{
                  'aria-label': 'Admonition Title',
                  ref: titleCapture.ref,
                }}
              />
              {titleField.error && (
                <Alert severity="error">{titleField.error}</Alert>
              )}
            </div>
          </AccordionSummary>

          <AccordionDetails
            sx={{
              // Same tint as the title row, so the callout reads as one block.
              backgroundColor: calloutFillColor,
              paddingTop: 0,
            }}
          >
            <NestedLexicalEditor<ContainerDirective>
              block={true}
              getContent={(node) => {
                return node.children;
              }}
              getUpdatedMdastNode={contentCapture.track}
              contentEditableProps={{
                'aria-label': 'Admonition Content',
                ref: contentCapture.ref,
              }}
            />
          </AccordionDetails>
        </Accordion>
      </Box>

      {/* Gutter buttons — absolutely positioned outside decorator at S/M, inside at L/None */}
      {!isPlayback && (
        <Box
          sx={{
            backgroundColor:
              muiTheme.palette.mode === 'dark' ? '#282b30e6' : '#EEEEEEe6',
            display: 'flex',
            position: 'absolute',
            top: backgroundColor ? blockPadding : 0,
            right: menuRight,
            zIndex: 100,
          }}
        >
          <Tooltip title="Edit Settings">
            <IconButton
              onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                e.stopPropagation();
                setConfigureAnchor(e.currentTarget);
              }}
            >
              <EditIcon />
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
              <PaletteIcon fontSize="small" />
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
        </Box>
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
