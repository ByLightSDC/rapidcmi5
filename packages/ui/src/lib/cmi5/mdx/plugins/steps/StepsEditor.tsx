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
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  Box,
  IconButton,
  Stack,
  SxProps,
  Tooltip,
  Typography,
} from '@mui/material';

/** Icons */
import ArrowBackIosIcon from '@mui/icons-material/ArrowBackIos';
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';
import DeleteIconButton from '../../components/DeleteIconButton';
import { BlockTools } from '../../components/BlockTools';
import RefreshIcon from '@mui/icons-material/Refresh';
import PaletteIcon from '@mui/icons-material/Palette';
import InsertLineReturnButton from '../../components/InsertLineReturnButton';

import { StepsContext } from './StepsContext';
import { StepDirectiveNode } from './types';

import { DEFAULT_STEP } from './constants';
import { ButtonIcon } from '../../../../utility/buttons';
import { parseStyleString } from '../../../markdown/MarkDownParser';
import { editorInPlayback$ } from '../../state/vars';
import { useCoursePresentation } from '../../contexts/PresentationContext';
import {
  resolveLessonThemeCSS,
  resolveBlockMaxWidth,
} from '../../../../styles/lessonThemeStyles';
import { ColorSelectionPopover } from '../../../../colors/ColorSelectionPopover';
import { SHAPE_PRESET_COLORS } from '../../constants/colors';
import { BlockAppearanceForm } from '../shared/BlockAppearanceForm';
import { useGutterRight } from '../shared/useGutterRight';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { BackgroundColorTrigger } from '../../../../colors/BackgroundColorTrigger';
import { useBackgroundColors } from '../../../../hooks/useBackgroundColors';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { SectionBar } from '../shared/SectionBar';
import { useButtonKeys } from '../shared/useButtonKeys';
import { isSection, useOpenSection } from '../shared/useSections';

/**
 * Steps Editor for steps directive
 * @param param0
 * @returns
 */
export const StepsEditor: React.FC<DirectiveEditorProps<StepDirectiveNode>> = ({
  lexicalNode,
  mdastNode,
  parentEditor,
}) => {
  const [openStep, setStep] = useOpenSection({ lexicalNode, parentEditor });
  // The open step can also be deleted as a part of the text around it.
  const step = Math.min(openStep, Math.max(mdastNode.children.length - 1, 0));
  const buttonsRef = useButtonKeys<HTMLDivElement>();
  const numbersRef = useButtonKeys<HTMLDivElement>();
  const previousRef = useButtonKeys<HTMLDivElement>();
  const nextRef = useButtonKeys<HTMLDivElement>();
  const idPrefix = useId();
  const [stepCount, setStepCount] = useState(0);
  const [sxProps, setSxProps] = useState<SxProps>({});

  const [isPlayback, readOnly] = useCellValues(editorInPlayback$, readOnly$);

  const { rc5Theme } = useCoursePresentation();
  const resolvedThemeCSS = resolveLessonThemeCSS(rc5Theme);
  const blockPadding = resolvedThemeCSS
    ? (resolvedThemeCSS.blockPadding ?? '0px')
    : '32px';

  const [contentWidth, setContentWidth] = useState<
    ContentWidthEnum | undefined
  >(mdastNode.attributes.contentWidth);
  const [blockAppearanceOpen, setBlockAppearanceOpen] = useState(false);
  const blockMaxWidth = resolveBlockMaxWidth(contentWidth);
  const { containerRef, menuRight } = useGutterRight(
    resolvedThemeCSS,
    blockMaxWidth,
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
  const headingRef = useRef<HTMLElement>(null);
  const isFirstStepRenderRef = useRef(true);

  /**
   * Title for the current step, derived directly from the mdast so it
   * updates in the same render as `step` (no state round-trip that could
   * lag behind or fail to change when titles repeat).
   */
  const title = useMemo(() => {
    if (
      Object.prototype.hasOwnProperty.call(
        mdastNode.children[step].attributes,
        'title',
      )
    ) {
      return mdastNode.children[step].attributes['title'] || '';
    }
    return '';
  }, [step, mdastNode]);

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
   * Handle Next Step
   * @param event
   */
  const handleNext = useCallback(
    (event: React.SyntheticEvent) => {
      setStep(step + 1);
    },
    [setStep, step],
  );

  /**
   * Handle Previous Step
   * @param event
   */
  const handlePrevious = useCallback(
    (event: React.SyntheticEvent) => {
      setStep(step - 1);
    },
    [setStep, step],
  );

  /**
   * Reset step to beginning
   * @param event
   */
  const handleReset = (event: React.SyntheticEvent) => {
    setStep(0);
  };

  /**
   * Set step to a given value
   * @param event
   */
  const handleStepChange = (newValue: number) => {
    setStep(newValue);
  };

  const focusHeading = useCallback(() => headingRef.current?.focus(), []);

  /**
   * UE Applies block style overrides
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
  }, [mdastNode]);

  /**
   * Moves focus to the step heading on step change so NVDA announces it.
   * Player only - skips the first render so the initially-active step
   * doesn't steal focus on page load.
   */
  useEffect(() => {
    const isFirstRender = isFirstStepRenderRef.current;
    isFirstStepRenderRef.current = false;

    if (isFirstRender || !isPlayback) {
      return;
    }

    headingRef.current?.focus();
  }, [step, isPlayback]);

  /**
   * UE calculates step count
   */
  useEffect(() => {
    let maxSteps = 0;
    for (let i = 0; i < mdastNode.children.length; i++) {
      if (mdastNode.children[i].name === 'stepContent') {
        maxSteps++;
      }
    }
    setStepCount(maxSteps);
  }, [mdastNode?.children?.length]);

  // Sync backgroundColor from mdastNode
  useEffect(() => {
    const bgColor = mdastNode?.attributes?.backgroundColor ?? '';
    setOverrideColor(bgColor);
  }, [mdastNode]);

  // Sync contentWidth from mdastNode
  useEffect(() => {
    setContentWidth(mdastNode.attributes.contentWidth);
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

  /**
   * Render Steps and Nested Content
   */
  return (
    <>
      <Box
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
          ...(blockMaxWidth
            ? {
                maxWidth: blockMaxWidth,
                marginLeft: 'auto',
                marginRight: 'auto',
              }
            : {}),
          marginTop: 0,
          marginBottom: 0,
        }}
      >
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{
            display: 'flex',
            // On a phone the two arrows go below the step, which gets the whole width.
            flexWrap: { xs: 'wrap', sm: 'nowrap' },
            justifyContent: { xs: 'space-between', sm: 'center' },
            alignContent: 'center',
            alignItems: 'center',
          }}
        >
          <div ref={previousRef}>
            <ButtonIcon
              id="previous-step"
              name="previous-step"
              tooltip="Previous Step"
              props={{
                disabled: step <= 0,
                onClick: handlePrevious,
              }}
              sxProps={{
                width: '48px',
                height: '48px',
              }}
            >
              <div style={{ position: 'relative' }}>
                <ArrowBackIosIcon
                  fontSize="large"
                  sx={{
                    position: 'absolute',
                    left: '-12px',
                    top: '-18px',
                  }}
                />
              </div>
            </ButtonIcon>
          </div>

          <Stack
            direction="column"
            sx={{
              flexGrow: 1,
              flexBasis: { xs: '100%', sm: 'auto' },
              order: { xs: -1, sm: 0 },
            }}
          >
            <StepsContext.Provider value={{ step, idPrefix }}>
              <div>
                {!isPlayback && (
                  <BlockTools
                    sx={{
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
                  </BlockTools>
                )}
              </div>
              {/* title  */}
              <Stack
                direction="column"
                sx={{
                  padding: 2,
                  boxShadow: 2,
                  borderColor: (theme: any) => `${theme.palette.divider}`,
                  borderStyle: 'solid',
                  borderWidth: '1px',
                  borderRadius: 1.5,
                  backgroundColor: (theme: any) =>
                    theme.palette.background.paper,
                  '& [data-lexical-editor="true"]': {
                    backgroundColor: 'transparent',
                  },
                  paddingRight: isPlayback ? 2 : '100px',
                }}
              >
                <Box ref={buttonsRef}>
                  <Box
                    sx={{
                      display: 'flex',
                      justifyContent: 'center',
                    }}
                  >
                    <Typography
                      ref={headingRef}
                      tabIndex={-1}
                      sx={{ padding: 2 }}
                      variant="h2"
                    >
                      {title || (isPlayback ? '' : 'Untitled')}
                    </Typography>
                  </Box>
                  {!isPlayback &&
                    !readOnly &&
                    mdastNode.children.every((item) =>
                      isSection(item, 'stepContent'),
                    ) && (
                      <SectionBar
                        lexicalNode={lexicalNode}
                        parentEditor={parentEditor}
                        noun="step"
                        index={step}
                        count={mdastNode.children.length}
                        name={title}
                        newSection={DEFAULT_STEP}
                        focusSection={focusHeading}
                        isVertical
                      />
                    )}
                </Box>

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
                    'aria-label': title
                      ? `${title} step content`
                      : 'Step content',
                  }}
                />
                <Stack
                  ref={numbersRef}
                  direction="row"
                  spacing={1}
                  sx={{
                    display: 'flex',
                    justifyContent: 'center',
                    alignContent: 'center',
                    alignItems: 'center',
                    paddingTop: 2,
                  }}
                >
                  {Array.from({ length: stepCount }).map((_, index) => (
                    <ButtonIcon
                      id={`step-${index}`}
                      name="reset-step"
                      tooltip={`Step ${index + 1}`}
                      props={{
                        id: `${idPrefix}-step-${index}`,
                        'aria-controls': `${idPrefix}-tabpanel-${index}`,
                        'aria-label': `Step ${index + 1}`,
                        onClick: () => handleStepChange(index),
                        'aria-current': index === step ? 'step' : undefined,
                      }}
                      sxProps={{
                        minWidth: '32px',
                        ...(index === step
                          ? {
                              color: 'primary.main',
                              backgroundColor: 'action.selected',
                            }
                          : {}),
                      }}
                    >
                      <Typography
                        sx={{
                          textDecoration:
                            index === step ? 'underline' : undefined,
                        }}
                      >
                        {index + 1}
                      </Typography>
                    </ButtonIcon>
                  ))}
                  <ButtonIcon
                    id="reset-step"
                    name="reset-step"
                    tooltip="Start Again"
                    props={{
                      disabled: step === 0,
                      onClick: handleReset,
                    }}
                  >
                    <RefreshIcon fontSize="medium" />
                  </ButtonIcon>
                </Stack>
              </Stack>
            </StepsContext.Provider>
          </Stack>

          <div ref={nextRef}>
            <ButtonIcon
              id="next-step"
              name="next-step"
              tooltip="Next Step"
              props={{
                disabled: step >= stepCount - 1,
                onClick: handleNext,
              }}
              sxProps={{
                width: '48px',
                height: '48px',
              }}
            >
              <div style={{ position: 'relative' }}>
                <ArrowForwardIosIcon
                  fontSize="large"
                  sx={{
                    position: 'absolute',
                    left: '-12px',
                    top: '-18px',
                  }}
                />
              </div>
            </ButtonIcon>
          </div>
        </Stack>
      </Box>

      <BlockAppearanceForm
        open={blockAppearanceOpen}
        currentContentWidth={contentWidth}
        onClose={() => setBlockAppearanceOpen(false)}
        onSave={(newContentWidth: ContentWidthEnum | undefined) => {
          setContentWidth(newContentWidth);
          parentEditor.update(
            () => {
              const attrs = { ...mdastNode.attributes };
              if (newContentWidth) {
                attrs.contentWidth = newContentWidth;
              } else {
                delete attrs.contentWidth;
              }
              lexicalNode.setMdastNode({ ...mdastNode, attributes: attrs });
            },
            { discrete: true },
          );
        }}
      />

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
    </>
  );
};
