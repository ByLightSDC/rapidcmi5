/*
 *   Copyright (c) 2025 By Light Professional IT Services LLC
 *   All rights reserved.
 */

import {
  DirectiveDescriptor,
  NestedLexicalEditor,
  useCellValue,
  readOnly$,
  $isFrontmatterNode,
  rootEditor$,
  syntaxExtensions$,
} from '@mdxeditor/editor';
import { useRealm } from '@mdxeditor/gurx';
import { RC5NestedLexicalEditor } from '../plugins/shared/RC5NestedLexicalEditor';
import {
  holdsMdast,
  useNestedFieldCapture,
} from '../plugins/shared/useNestedFieldCapture';
import { useUnwrapBlock } from '../plugins/shared/useUnwrapBlock';
import { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { $dfs } from '@lexical/utils';
import { $getRoot, type LexicalEditor } from 'lexical';
import { visit } from 'unist-util-visit';
import YAML from 'yaml';

import type * as Mdast from 'mdast';
import type { ContainerDirective, TextDirective } from 'mdast-util-directive';
import type { MdxJsxTextElement } from 'mdast-util-mdx';
import { parseAnimation } from '../animation/parseAnimation';
import { convertMarkdownToMdast } from '../util/conversion';
import {
  animDirectiveClickHandler$,
  slideAnimationsForDirectives$,
  animationToUnwrap$,
  animDeletePortalTargets$,
} from '../plugins/animation-directive';

// MUI components for Accordion-style icons
import { Box, IconButton, Stack, Tooltip } from '@mui/material';
import DeleteForeverIcon from '@mui/icons-material/DeleteForever';
import { debugLog } from '../../../utility/logger';
import { useToaster } from '../../../utility/useToaster';

const unreadableSettingsMessage =
  'Another animation on this slide has a setting that is missing or cannot be read, ' +
  'such as its order, so nothing was changed. To correct it, open the source view ' +
  'with Edit Markdown.';

/**
 * Puts the cursor in an editor before this function returns. The editor would
 * otherwise do that a moment later, and a change made in between could leave the
 * cursor out, so that the next words of the author would go nowhere.
 */
function focusAtOnce(editor: LexicalEditor) {
  editor.focus();
  editor.update(() => undefined, { discrete: true });
}

/**
 * Checks that the settings of every animation on the slide can be read. The
 * editor leaves out those it cannot read, also when they belong to the block
 * that is cleared, and would drop them with the next change. The front matter is
 * read here, because the list that the editor shows follows it a moment later.
 */
function $canReadAllSettings(): boolean {
  const firstChild = $getRoot().getFirstChild();
  if (!$isFrontmatterNode(firstChild)) return true;
  const animations: unknown =
    YAML.parse(firstChild.getYaml())?.animations ?? [];
  return (
    Array.isArray(animations) &&
    animations.every((value) => Number.isFinite(parseAnimation(value)?.order))
  );
}

type SyntaxExtensions = Parameters<typeof convertMarkdownToMdast>[1];

/**
 * Returns the content of a table or a sized image that a block holds as raw HTML,
 * or nothing when it cannot be read.
 */
function readRawHtml(html: string, syntaxExtensions: SyntaxExtensions) {
  try {
    return convertMarkdownToMdast(html, syntaxExtensions);
  } catch {
    return undefined;
  }
}

/**
 * Checks whether a block of the slide uses an animation, also inside another
 * block or in a table there. A copied block shares the animation with the first
 * one. Content that cannot be read counts as a use, so that no settings are lost.
 */
function $isAnimationUsed(
  animId: string,
  syntaxExtensions: SyntaxExtensions,
): boolean {
  let used = false;
  const check = (child: Mdast.Nodes) => {
    used ||=
      (child.type === 'containerDirective' || child.type === 'textDirective') &&
      child.name === 'anim' &&
      child.attributes?.['id'] === animId;
  };
  $dfs().forEach(({ node }) => {
    if (!holdsMdast(node)) return;
    visit(node.getMdastNode(), (child) => {
      check(child);
      if (used || child.type !== 'html') return;
      const content = readRawHtml(child.value, syntaxExtensions);
      if (content) visit(content, check);
      else used = true;
    });
  });
  return used;
}

/**
 * Takes the settings of an animation out of the front matter of the slide, unless
 * another block still uses them.
 */
function $removeAnimationSettings(
  animId: string,
  syntaxExtensions: SyntaxExtensions,
) {
  if ($isAnimationUsed(animId, syntaxExtensions)) return;
  const firstChild = $getRoot().getFirstChild();
  if (!$isFrontmatterNode(firstChild)) {
    console.warn('⚠️ [AnimDirectiveDescriptor] No frontmatter node found');
    return;
  }
  try {
    const frontmatter = YAML.parse(firstChild.getYaml()) || {};
    const kept: { order: number }[] = (frontmatter.animations || []).filter(
      (anim: { directiveId?: string }) => anim.directiveId !== animId,
    );
    // The others keep the order in which they play, which can differ from the
    // order in which they are listed. They are ranked by their place in the list,
    // because an entry that YAML repeats with an alias is the same object twice.
    const played = kept
      .map((_, index) => index)
      .sort((a, b) => kept[a].order - kept[b].order);
    const animations = kept.map((anim, index) => ({
      ...anim,
      order: played.indexOf(index) + 1,
    }));

    if (animations.length > 0) {
      frontmatter.animations = animations;
    } else {
      delete frontmatter.animations;
    }
    firstChild.setYaml(YAML.stringify(frontmatter));
  } catch (e) {
    console.error(
      '❌ [AnimDirectiveDescriptor] Failed to parse/update frontmatter:',
      e,
    );
  }
}

/**
 * Returns a function that clears an animation, which keeps its content and
 * removes its settings. The slide stays as it is when the settings of another
 * animation cannot be read, and the author is told so.
 * @param animId The ID that the directive and its settings share
 * @param options The directive to take apart, as for `useUnwrapBlock`
 */
function useClearAnimation(
  animId: string,
  options: Parameters<typeof useUnwrapBlock>[0],
) {
  const realm = useRealm();
  const displayToaster = useToaster();
  const unwrapBlock = useUnwrapBlock(options);

  return useCallback(() => {
    const slide = realm.getValue(rootEditor$)?.getEditorState();
    if (slide && !slide.read($canReadAllSettings)) {
      displayToaster({
        message: unreadableSettingsMessage,
        severity: 'warning',
      });
      return;
    }
    unwrapBlock(() =>
      $removeAnimationSettings(animId, realm.getValue(syntaxExtensions$)),
    );
  }, [animId, displayToaster, realm, unwrapBlock]);
}

/**
 * Animation Directive Descriptor
 *
 * Allows users to wrap content with animation directives
 *
 * Example markdown:
 * ```markdown
 * ---
 * animations:
 *   - id: anim_fadeIn_1
 *     order: 1
 *     directiveId: anim_fadeIn_1
 *     entranceEffect: fadeIn
 *     trigger: onSlideOpen
 *     duration: 0.5
 *     delay: 0
 *     enabled: true
 * ---
 *
 * :::anim{id="anim_fadeIn_1"}
 * # This heading will fade in
 * :::
 *
 * :::anim{id="anim_slideIn_2"}
 * ![Image description](./image.png)
 * :::
 * ```
 *
 * This descriptor:
 * - Uses containerDirective (three colons) for block-level wrapping
 * - Accepts an `id` attribute that links to frontmatter animation config
 * - Renders content with a visual indicator showing animation order
 * - Allows nested MDX content (paragraphs, images, videos, even :fx directives)
 * - Clickable indicator opens animation panel
 */
export const AnimDirectiveDescriptor: DirectiveDescriptor<ContainerDirective> =
  {
    name: 'anim',
    type: 'containerDirective',
    testNode(node) {
      return node.name === 'anim' && node.type === 'containerDirective';
    },
    attributes: ['id'],
    hasChildren: true,
    Editor: ({ mdastNode, lexicalNode, parentEditor }) => {
      const animId = mdastNode.attributes?.['id'] || 'unknown';
      const containerRef = useRef<HTMLDivElement>(null);
      const [isHovered, setIsHovered] = useState(false);
      const [isSelected, setIsSelected] = useState(false);
      const isReadOnly = useCellValue(readOnly$);

      // NEW ARCHITECTURE: Read order directly from slideAnimations$ cell
      const allAnimations = useCellValue(slideAnimationsForDirectives$);
      const myAnimation = allAnimations.find((a) => a.directiveId === animId);
      const timelineOrder = myAnimation?.order ?? null;

      // Check if this is the last animation for this directive
      const remainingForDirective = allAnimations.filter(
        (a) => a.directiveId === animId,
      );
      const isLastAnimation = remainingForDirective.length === 1;

      // Get click handler from plugin parameters
      const clickHandler = useCellValue(animDirectiveClickHandler$);

      // Drawer-side portal target for this animation's Delete button.
      // When present (drawer open + this row expanded), the button is rendered
      // into the drawer and we suppress the inline floating overlay. When null,
      // we fall back to the inline overlay shown on hover/select.
      const deletePortalTargets = useCellValue(animDeletePortalTargets$);
      const deletePortalTarget = deletePortalTargets[animId] ?? null;

      // Watch for selection changes (data-animation-selected attribute)
      useEffect(() => {
        const element = containerRef.current;
        if (!element) return;

        const observer = new MutationObserver((mutations) => {
          mutations.forEach((mutation) => {
            if (mutation.attributeName === 'data-animation-selected') {
              const selected =
                element.getAttribute('data-animation-selected') === 'true';
              setIsSelected(selected);
            }
          });
        });

        observer.observe(element, { attributes: true });

        // Check initial state
        const selected =
          element.getAttribute('data-animation-selected') === 'true';
        setIsSelected(selected);

        return () => observer.disconnect();
      }, [animId]);

      const handleRemoveAnimation = useClearAnimation(animId, {
        lexicalNode,
        parentEditor,
        block: true,
      });

      const handleIndicatorClick = useCallback(() => {
        if (clickHandler) {
          clickHandler(animId);
        }
      }, [animId, clickHandler]);

      // Watch for unwrap requests via cell
      const unwrapRequestedFor = useCellValue(animationToUnwrap$);

      useEffect(() => {
        // Skip if no unwrap is requested
        if (!unwrapRequestedFor) return;

        // Only trigger unwrap if this is OUR animation
        if (myAnimation && myAnimation.id === unwrapRequestedFor) {
          handleRemoveAnimation();
        }
      }, [unwrapRequestedFor, myAnimation, animId, handleRemoveAnimation]);

      return (
        <div
          ref={containerRef}
          className="anim-directive-wrapper"
          style={{
            position: 'relative',
            padding: '0', // No padding - let content flow naturally
            margin: '0',
            border: 'none', // No border on container
            borderRadius: '0',
            backgroundColor: 'transparent', // No background
            transition: 'all 0.2s ease',
          }}
          data-anim-id={animId}
          data-anim-directive-id={animId}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
        >
          {/* Content with icons on the right - Accordion style */}
          <Stack direction="row" spacing={1}>
            {/* Order badge - PowerPoint-style numbered badge */}
            {!isReadOnly && (
              <div
                onClick={handleIndicatorClick}
                style={{
                  position: 'absolute',
                  top: '-10px',
                  left: '-10px',
                  minWidth: '24px',
                  height: '24px',
                  padding: '0 4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '11px',
                  fontWeight: 'bold',
                  fontFamily:
                    '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                  backgroundColor: isSelected ? '#f4b183' : '#d0d0d0',
                  color: isSelected ? '#000' : '#666',
                  border: '2px solid #fff',
                  borderRadius: '2px',
                  cursor: 'pointer',
                  zIndex: isSelected ? 20 : 10,
                  userSelect: 'none',
                  boxShadow: isSelected
                    ? '0 2px 6px rgba(0, 0, 0, 0.3)'
                    : '0 1px 3px rgba(0, 0, 0, 0.2)',
                  opacity: isHovered || isSelected ? 1 : 0.85,
                  transform: isSelected ? 'scale(1.05)' : 'scale(1)',
                  transition: 'all 0.2s ease',
                }}
                title={`Animation: ${animId}${timelineOrder ? ` (Order: ${timelineOrder})` : ''}\nClick to select`}
              >
                {timelineOrder ?? '?'}
              </div>
            )}

            {/* Nested content */}
            <Box sx={{ flex: 1 }}>
              <RC5NestedLexicalEditor<ContainerDirective>
                block={true}
                getContent={(node) => node.children}
                getUpdatedMdastNode={(mdastNode, children: any) => ({
                  ...mdastNode,
                  children,
                })}
                contentEditableProps={{ 'aria-label': 'Animation content' }}
              />
            </Box>

            {/* Delete icon. Rendered into the Animation Drawer row when that
                animation's portal slot is mounted; otherwise falls back to the
                inline overlay shown on hover/select. The portaled button blurs
                the slide editor on click, so we refocus it first, which leaves
                the author in the slide. The animation is cleared in the click
                itself, because the slide can be read again a moment later. */}
            {!isReadOnly &&
              deletePortalTarget &&
              createPortal(
                <Tooltip
                  title={
                    isLastAnimation
                      ? 'Clear Animation (unwrap content)'
                      : 'Remove Animation'
                  }
                >
                  <span>
                    <IconButton
                      size="small"
                      disabled={!isLastAnimation}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!isLastAnimation) return;
                        focusAtOnce(parentEditor);
                        handleRemoveAnimation();
                      }}
                      sx={{ opacity: isLastAnimation ? 1 : 0.3 }}
                    >
                      <DeleteForeverIcon fontSize="small" color="primary" />
                    </IconButton>
                  </span>
                </Tooltip>,
                deletePortalTarget,
              )}
            {!isReadOnly &&
              !deletePortalTarget &&
              (isHovered || isSelected) && (
                <Box
                  sx={{
                    backgroundColor: '#EEEEEEe6',
                    position: 'absolute',
                    left: '16px', // Badge at left:-10px + 24px width + 2px gap = 16px
                    top: '-10px', // Align with badge top
                    display: 'flex',
                    borderRadius: '4px',
                  }}
                >
                  <Tooltip
                    title={
                      isLastAnimation
                        ? 'Clear Animation (unwrap content)'
                        : 'Remove Animation'
                    }
                  >
                    <IconButton
                      size="small"
                      disabled={!isLastAnimation}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (isLastAnimation) {
                          handleRemoveAnimation();
                        }
                      }}
                      sx={{
                        opacity: isLastAnimation ? 1 : 0.3,
                      }}
                    >
                      <DeleteForeverIcon fontSize="small" color="primary" />
                    </IconButton>
                  </Tooltip>
                </Box>
              )}
          </Stack>
        </div>
      );
    },
  };

/**
 * Inline Animation Directive Descriptor
 *
 * Allows users to animate inline text spans within paragraphs.
 *
 * Example markdown:
 * ```markdown
 * This is a paragraph with :anim[animated text]{id="anim_1"} inline.
 * ```
 *
 * This descriptor:
 * - Uses textDirective (single colon) for inline wrapping
 * - Accepts an `id` attribute that links to frontmatter animation config
 * - Renders as inline-block span with visual indicator
 * - Shares same animation system as block animations
 */
export const InlineAnimDirectiveDescriptor: DirectiveDescriptor<TextDirective> =
  {
    name: 'anim',
    type: 'textDirective',
    testNode(node) {
      return node.name === 'anim' && node.type === 'textDirective';
    },
    attributes: ['id'],
    hasChildren: true,
    Editor: ({ mdastNode, lexicalNode, parentEditor }) => {
      const animId = mdastNode.attributes?.['id'] || 'unknown';
      // The text is a field of this animation, which a capture of the
      // document passes to the parent editor even while it has focus.
      const textCapture = useNestedFieldCapture<MdxJsxTextElement>({
        lexicalNode,
        parentEditor,
        name: 'text',
        block: false,
        getUpdatedMdastNode: (mdastNode, children: any) => ({
          ...mdastNode,
          children,
        }),
      });
      const containerRef = useRef<HTMLSpanElement>(null);
      const [isHovered, setIsHovered] = useState(false);
      const [isSelected, setIsSelected] = useState(false);
      const isReadOnly = useCellValue(readOnly$);
      const clickHandler = useCellValue(animDirectiveClickHandler$);

      // Drawer-side portal target for this animation's Delete button. See the
      // block descriptor above for rationale.
      const deletePortalTargets = useCellValue(animDeletePortalTargets$);
      const deletePortalTarget = deletePortalTargets[animId] ?? null;

      // NEW ARCHITECTURE: Read order directly from slideAnimations$ cell (matching block descriptor)
      const allAnimations = useCellValue(slideAnimationsForDirectives$);
      const myAnimation = allAnimations.find((a) => a.directiveId === animId);
      const timelineOrder = myAnimation?.order ?? null;

      // Check if this is the last animation for this directive
      const remainingForDirective = allAnimations.filter(
        (a) => a.directiveId === animId,
      );
      const isLastAnimation = remainingForDirective.length === 1;

      // Add data attributes for animation targeting
      useEffect(() => {
        if (containerRef.current) {
          const nodeKey = lexicalNode.getKey();
          containerRef.current.setAttribute('data-anim-directive-id', animId);
          containerRef.current.setAttribute('data-animation-id', nodeKey);
          containerRef.current.setAttribute('data-lexical-key', nodeKey);
        }
      }, [animId, lexicalNode]);

      // Watch for selection changes
      useEffect(() => {
        const element = containerRef.current;
        if (!element) return;

        const observer = new MutationObserver((mutations) => {
          mutations.forEach((mutation) => {
            if (mutation.attributeName === 'data-animation-selected') {
              const selected =
                element.getAttribute('data-animation-selected') === 'true';
              setIsSelected(selected);
            }
          });
        });

        observer.observe(element, { attributes: true });
        const selected =
          element.getAttribute('data-animation-selected') === 'true';
        setIsSelected(selected);

        return () => observer.disconnect();
      }, [animId]);

      const handleRemoveAnimation = useClearAnimation(animId, {
        lexicalNode,
        parentEditor,
        block: false,
      });

      const handleIndicatorClick = useCallback(() => {
        debugLog(
          '🎯 [InlineAnimDirectiveDescriptor] Inline badge clicked - opening drawer/selecting',
          { animId },
          undefined,
          'wrap',
        );

        // Just open drawer or select - never delete from badge click
        if (clickHandler) {
          clickHandler(animId);
        }
      }, [animId, clickHandler]);

      // Watch for unwrap requests via cell (same as block descriptor)
      const unwrapRequestedFor = useCellValue(animationToUnwrap$);

      useEffect(() => {
        // Skip if no unwrap is requested
        if (!unwrapRequestedFor) return;

        debugLog(
          '🔔 [InlineAnimDirectiveDescriptor] Unwrap requested for animation',
          { unwrapRequestedFor, myAnimationId: myAnimation?.id, animId },
          undefined,
          'wrap',
        );

        // Only trigger unwrap if this is OUR animation
        if (myAnimation && myAnimation.id === unwrapRequestedFor) {
          debugLog(
            '✅ [InlineAnimDirectiveDescriptor] Unwrap matches our animation - triggering unwrap',
            { unwrapRequestedFor },
            undefined,
            'wrap',
          );
          handleRemoveAnimation();
        }
      }, [unwrapRequestedFor, myAnimation, animId, handleRemoveAnimation]);

      return (
        <span
          ref={containerRef}
          className="anim-directive-inline"
          style={{
            display: 'inline-block',
            position: 'relative',
            padding: '0',
            margin: '0',
            transition: 'all 0.2s ease',
          }}
          data-anim-id={animId}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
        >
          {/* Inline badge - smaller, positioned above text */}
          {!isReadOnly && (
            <div
              onClick={handleIndicatorClick}
              style={{
                position: 'absolute',
                top: '-12px',
                left: '-6px',
                minWidth: '18px',
                height: '18px',
                padding: '0 3px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '9px',
                fontWeight: 'bold',
                fontFamily:
                  '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                backgroundColor: isSelected ? '#f4b183' : '#d0d0d0',
                color: isSelected ? '#000' : '#666',
                border: '2px solid #fff',
                borderRadius: '2px',
                cursor: 'pointer',
                zIndex: isSelected ? 20 : 10,
                userSelect: 'none',
                boxShadow: isSelected
                  ? '0 2px 4px rgba(0, 0, 0, 0.3)'
                  : '0 1px 2px rgba(0, 0, 0, 0.2)',
                opacity: isHovered || isSelected ? 1 : 0.85,
                transform: isSelected ? 'scale(1.05)' : 'scale(1)',
                transition: 'all 0.2s ease',
              }}
              title={`Animation: ${animId}${timelineOrder ? ` (Order: ${timelineOrder})` : ''}\nClick to open animation panel`}
            >
              {timelineOrder ?? '?'}
            </div>
          )}

          {/* Delete icon. Drawer portal when available; inline overlay otherwise.
              See block descriptor for the refocus-on-portal-click rationale. */}
          {!isReadOnly &&
            deletePortalTarget &&
            createPortal(
              <Tooltip
                title={
                  isLastAnimation
                    ? 'Remove Animation (unwrap content)'
                    : 'Remove Animation'
                }
              >
                <span>
                  <IconButton
                    size="small"
                    disabled={!isLastAnimation}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!isLastAnimation) return;
                      focusAtOnce(parentEditor);
                      handleRemoveAnimation();
                    }}
                    sx={{ opacity: isLastAnimation ? 1 : 0.3 }}
                  >
                    <DeleteForeverIcon fontSize="small" color="primary" />
                  </IconButton>
                </span>
              </Tooltip>,
              deletePortalTarget,
            )}
          {!isReadOnly && !deletePortalTarget && (isHovered || isSelected) && (
            <Box
              sx={{
                position: 'absolute',
                left: '14px', // Badge at left:-6px + 18px width + 2px gap = 14px
                top: '-12px', // Align with badge top
                display: 'flex',
                backgroundColor: '#EEEEEEe6',
                borderRadius: '3px',
                zIndex: 100,
              }}
            >
              <Tooltip
                title={
                  isLastAnimation
                    ? 'Remove Animation (unwrap content)'
                    : 'Remove Animation'
                }
              >
                <IconButton
                  size="small"
                  disabled={!isLastAnimation}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (isLastAnimation) {
                      handleRemoveAnimation();
                    }
                  }}
                  sx={{
                    padding: '2px',
                    opacity: isLastAnimation ? 1 : 0.3,
                  }}
                >
                  <DeleteForeverIcon
                    sx={{ fontSize: '14px' }}
                    color="primary"
                  />
                </IconButton>
              </Tooltip>
            </Box>
          )}

          {/* Generic inline content rendering - handles ALL PhrasingContent types */}
          {/* Uses MdxJsxTextElement (like FxDirective) to prevent consuming entire line width */}
          <NestedLexicalEditor<MdxJsxTextElement | MdxJsxTextElement>
            getContent={(node) => node.children}
            getUpdatedMdastNode={textCapture.track}
            block={false}
            contentEditableProps={{
              'aria-label': 'Animated text content',
              ref: textCapture.ref,
            }}
          />
        </span>
      );
    },
  };
