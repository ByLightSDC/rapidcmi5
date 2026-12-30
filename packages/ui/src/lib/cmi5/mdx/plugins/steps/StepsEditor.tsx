import { activityLayout } from '../../../../styles/theme/activities';
import {
  BlockHeader,
  type BlockHeaderProps,
} from '../../components/BlockHeader';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { blockLayout } from '../../../../styles/theme/blocks';
import { controlSizes } from '../../../../styles/theme/controls';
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

import {
  ToolbarButton,
  ToolButton,
} from '../../../../inputs/buttons/ToolButton';
import { Box, LinearProgress, Stack, SxProps, Typography } from '@mui/material';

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
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { useBackgroundColors } from '../../../../hooks/useBackgroundColors';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { SectionBar, SectionHeading } from '../shared/SectionBar';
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
  // The source of a slide can put other content between the steps.
  const steps = mdastNode.children.filter((item) =>
    isSection(item, 'stepContent'),
  );
  const hasOnlySteps = steps.length === mdastNode.children.length;
  // The open step can also be deleted as a part of the text around it.
  const step = Math.min(openStep, Math.max(steps.length - 1, 0));
  const buttonsRef = useButtonKeys<HTMLDivElement>();
  const numbersRef = useButtonKeys<HTMLDivElement>();
  const idPrefix = useId();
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
  const [alignmentSlot, setAlignmentSlot] = useState<HTMLDivElement | null>(
    null,
  );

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
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isFirstStepRenderRef = useRef(true);

  /**
   * Title for the current step, derived directly from the mdast so it
   * updates in the same render as `step` (no state round-trip that could
   * lag behind or fail to change when titles repeat). The block can have no
   * step at all.
   */
  const title = steps[step]?.attributes?.['title'] || '';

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

  const progress = steps.length > 0 && (
    <Stack
      direction="row"
      alignItems="center"
      sx={{
        minHeight: controlSizes.target,
        gap: blockLayout.stepGap,
        mb: isPlayback || readOnly ? blockLayout.stepGap : 0,
      }}
    >
      <Typography
        component="span"
        color="primary"
        sx={{
          fontSize: controlSizes.text,
          fontWeight: 600,
          whiteSpace: 'nowrap',
        }}
      >
        Step {step + 1} of {steps.length}
      </Typography>
      <LinearProgress
        aria-label="Step progress"
        variant="determinate"
        value={((step + 1) / steps.length) * 100}
        sx={{ flex: 1, height: blockLayout.stepTrack, borderRadius: 1 }}
      />
    </Stack>
  );
  const header: BlockHeaderProps = {
    title: 'Guided steps',
    after: { parentEditor, lexicalNode },
    backgroundColor,
    onBackground: openPickerAt,
    onOpen: () => setBlockAppearanceOpen(true),
  };
  return (
    <>
      <Box
        data-rc-fill-row=""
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
        <StepsContext.Provider value={{ step, idPrefix, alignmentSlot }}>
          <Stack
            direction="column"
            sx={{
              '&:not(:focus-within) [data-rc-step-alignment]': {
                visibility: 'hidden',
              },
              padding: blockLayout.stepInset,
              container: 'steps / inline-size',
              boxShadow: 2,
              border: 1,
              borderColor: 'divider',
              borderRadius: 1.5,
              backgroundColor: (theme: any) => theme.palette.background.paper,
              '& [data-lexical-editor="true"]': {
                backgroundColor: 'transparent',
              },
            }}
          >
            <Box
              ref={buttonsRef}
              sx={{
                '& h3': {
                  minHeight: controlSizes.target,
                  display: 'flex',
                  alignItems: 'center',
                },
              }}
            >
              {!isPlayback && !readOnly && hasOnlySteps ? (
                <SectionBar
                  lexicalNode={lexicalNode}
                  parentEditor={parentEditor}
                  noun="step"
                  index={step}
                  count={steps.length}
                  name={title}
                  newSection={DEFAULT_STEP}
                  focusSection={focusHeading}
                  isVertical
                  header={header}
                  headingRef={headingRef}
                  titleActions={
                    <Box
                      ref={setAlignmentSlot}
                      data-rc-step-alignment=""
                      sx={{ display: 'flex', flexWrap: 'wrap' }}
                    />
                  }
                >
                  {progress}
                </SectionBar>
              ) : (
                <>
                  {!isPlayback && !readOnly && <BlockHeader {...header} />}
                  {progress}
                  <SectionHeading
                    data-section="step"
                    ref={headingRef}
                    tabIndex={-1}
                  >
                    {title || (isPlayback ? '' : 'Untitled')}
                  </SectionHeading>
                </>
              )}
            </Box>

            <RC5NestedLexicalEditor<ContainerDirective>
              ownsBlock
              // Text outside the steps has no other field to save it.
              name={hasOnlySteps && steps.length > 0 ? undefined : 'content'}
              block={true}
              getContent={(node) => {
                return node.children;
              }}
              getUpdatedMdastNode={(node, children: any) => ({
                ...node,
                children,
              })}
              contentEditableProps={{
                style: { paddingLeft: 0, paddingRight: 0 },
                'aria-label': title ? `${title} step content` : 'Step content',
              }}
            />
            <Stack
              ref={numbersRef}
              useFlexGap
              flexWrap="wrap"
              direction="row"
              spacing={1}
              sx={{
                display: 'flex',
                ...blockLayout.stepFooter,
                justifyContent: 'space-between',
                alignContent: 'center',
                alignItems: 'center',
                paddingTop: 2,
              }}
            >
              <ToolbarButton
                label={isPlayback ? 'Previous step' : 'Previous'}
                data-testid="previous-step"
                Icon={ChevronLeft}
                disabled={step === 0}
                onClick={handlePrevious}
              >
                <span>{isPlayback ? 'Previous step' : 'Previous'}</span>
              </ToolbarButton>
              <Stack
                direction="row"
                flexWrap="wrap"
                alignItems="center"
                justifyContent="center"
              >
                {steps.map((_, index) => (
                  <ButtonIcon
                    key={index}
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
                      ...activityLayout.target,
                      ...(index === step
                        ? {
                            color: 'primary.main',
                            backgroundColor: 'action.selected',
                          }
                        : {}),
                    }}
                  >
                    <Typography>{index + 1}</Typography>
                  </ButtonIcon>
                ))}
                <ToolButton
                  data-testid="reset-step"
                  label={isPlayback ? 'Start again' : 'reset-step'}
                  hint="Start again"
                  Icon={RotateCcw}
                  disabled={step === 0}
                  onClick={handleReset}
                />
              </Stack>
              <ToolbarButton
                label="Next step"
                data-testid="next-step"
                Icon={ChevronRight}
                variant="tinted"
                disabled={step >= steps.length - 1}
                onClick={handleNext}
                iconEnd
              >
                <span>Next step</span>
              </ToolbarButton>
            </Stack>
          </Stack>
        </StepsContext.Provider>
      </Box>

      <BlockAppearanceForm
        blockKey={lexicalNode.getKey()}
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
