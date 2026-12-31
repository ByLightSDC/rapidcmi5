import {
  DirectiveEditorProps,
  readOnly$,
  syntaxExtensions$,
  useCellValues,
  useRealm,
} from '@mdxeditor/editor';
import type { ContainerDirective } from 'mdast-util-directive';

import { useInlineMarkdown } from '../shared/inlineToMarkdown';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import Popper, { PopperPlacementType } from '@mui/material/Popper';
import { createPortal } from 'react-dom';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';

import {
  Alert,
  Box,
  Divider,
  IconButton,
  Paper,
  Stack,
  SxProps,
  Tooltip,
} from '@mui/material';
import Fade from '@mui/material/Fade';

/** Icons */
import { CircleMinus, CirclePlus, Trash2 } from 'lucide-react';
import { controlSizes } from '../../../../styles/theme/controls';

import { ImageLabelDirectiveNode } from './types';
import { openLabels$ } from './vars';
import { useSelector } from 'react-redux';
import { ButtonIcon } from '../../../../utility/buttons';
import { debugLog } from '../../../../utility/logger';
import { editorInPlayback$ } from '../../state/vars';
import { dividerColor } from '../../../../redux/commonAppReducer';
import { onCheckClickOutsideImageLabel } from './methods';
import { toolbarRect$ } from '../toolbar/vars';
import { RC5NestedLexicalEditor } from '../shared/RC5NestedLexicalEditor';
import { slideElement } from '../shared/slideElement';

/**
 * Accordion Editor for accordion directives
 * @param param0
 * @returns
 */
export const ImageLabelEditor: React.FC<
  DirectiveEditorProps<ImageLabelDirectiveNode>
> = ({ lexicalNode, mdastNode, parentEditor }) => {
  const popperRef = useRef<null | HTMLDivElement>(null);
  const [editor] = useLexicalComposerContext();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [placement, setPlacement] = useState<PopperPlacementType>();
  const [maxHeight, setMaxHeight] = useState<number>(999);
  const [maxWidth, setMaxWidth] = useState<number>(999);
  const [portalTarget, setPortalTarget] = useState<any>(null);

  const [isHovered, setIsHovered] = useState(false);
  const themedDividerColor = useSelector(dividerColor);

  const [sxProps, setSxProps] = useState<SxProps>({});
  const [title, setTitle] = useState(mdastNode.attributes.title);

  const realm = useRealm();
  const [isPlayback, readOnly, syntaxExtensions, openLabels] = useCellValues(
    editorInPlayback$,
    readOnly$,
    syntaxExtensions$,
    openLabels$,
  );

  /**
   * Safely retrieves the value of a specific attribute from a node's attributes object.
   *
   * @param nodeAttributes - An object representing attribute key-value pairs,
   *                         where each value can be a string, null, or undefined.
   * @param attributeName - The name of the attribute to retrieve.
   *
   * @returns The value of the attribute if it exists (even if null), or `undefined` if the key is not present.
   */
  const getAttributeValue = (
    nodeAttributes: Record<string, string | null | undefined>,
    attributeName: string,
  ) => {
    if (attributeName in nodeAttributes) {
      return nodeAttributes[attributeName];
    }
    return undefined;
  };

  /**
   * Image Id from attributes
   */
  const imageId: string =
    getAttributeValue(mdastNode.attributes, 'imageId') || '';

  /**
   * Label Title
   */
  const theTitle: string =
    getAttributeValue(mdastNode.attributes, 'title') || '';
  const titleField = useInlineMarkdown(theTitle, syntaxExtensions);
  const titleAlert = titleField.error && (
    <Alert severity="error">{titleField.error}</Alert>
  );
  const transientId = lexicalNode.getKey();
  const isOpen = openLabels.get(imageId) === transientId;

  /**
   * Label Position from attributes
   */
  const pos = useMemo(() => {
    const xyPos = [0, 0];

    try {
      if (typeof mdastNode.attributes?.x !== 'undefined') {
        xyPos[0] = parseFloat(mdastNode.attributes.x);
      }
      if (typeof mdastNode.attributes?.y !== 'undefined') {
        xyPos[1] = parseFloat(mdastNode.attributes.y);
      }
    } catch (e) {
      debugLog('image label x y could not be parsed');
    }
    return xyPos;
  }, [mdastNode.attributes?.x, mdastNode.attributes?.y]);

  /**
   * Determines vertical or horizontal image layout
   * then sets placement based on what provides the most space for content
   * @returns
   */
  const checkLabelPlacement = () => {
    const imgEl = slideElement(parentEditor, imageId);
    if (imgEl) {
      const imageRect = imgEl.getBoundingClientRect();

      //pos 0 is X distance from image left to marker
      //pos 1 is Y dist from image top to marker

      // determine vertical or horizontal layout
      // then determine placement based on where there is the most space
      if (imageRect.height > imageRect.width) {
        //align top or bottom
        const bottomHeight = imageRect.height - pos[1];
        setMaxWidth(imageRect.width);
        if (pos[1] > bottomHeight) {
          //align left
          setPlacement('top');
          setMaxHeight(pos[1]);
        } else {
          //align right
          setPlacement('bottom');
          setMaxHeight(bottomHeight);
        }
      } else {
        //align left or right
        setMaxHeight(imageRect.height);
        const rightWidth = imageRect.width - pos[0];
        if (pos[0] > imageRect.width - pos[0]) {
          //align left
          setPlacement('left');
          setMaxHeight(pos[0]);
        } else {
          //align right
          setPlacement('right');
          setMaxHeight(rightWidth);
        }
      }
    }
  };

  /**
   * Detect clicks outside of open label content
   * If mouse is in toolbar area, disregard the click so users can apply text effects
   * If mouse is in label content, disregard
   * If mouse is outside label content, hide
   * @param event
   * @returns
   */
  const handleMouseDown = (event: MouseEvent) => {
    // detect click in toolbar area
    if (
      !isPlayback &&
      toolbarRect$.value &&
      event.clientX >= toolbarRect$.value.left &&
      event.clientY < toolbarRect$.value.bottom
    ) {
      //ignore clicks on toolbar so user can apply text effects
      return;
    }

    // if clicking on label content, ignore
    const target = event.target as HTMLElement;
    if (popperRef.current?.contains(target)) {
      return;
    }

    // detect click outside
    document.removeEventListener('mousedown', handleMouseDown);
    onCheckClickOutsideImageLabel(realm, imageId);
  };

  /**
   * Close the label content, if open
   */
  const closeLabel = () => {
    document.removeEventListener('mousedown', handleMouseDown);
    onCheckClickOutsideImageLabel(realm, imageId);
  };

  /**
   * Toggle Label Content open/closed
   * @param event
   */
  const handleToggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (imageId) {
      if (isOpen) {
        closeLabel();
      } else {
        checkLabelPlacement();
        setAnchorEl(event?.currentTarget);
        realm.pub(openLabels$, new Map(openLabels).set(imageId, transientId));
        document.removeEventListener('mousedown', handleMouseDown);
        document.addEventListener('mousedown', handleMouseDown);
      }
    } else {
      debugLog('no imageId found for label');
    }
  };

  // Escape closes the label independent of the toggle button, which NVDA can
  // lose track of right after it causes a DOM change (confirmed live).
  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      // A label behind Preview stays open for the author.
      if (event.key !== 'Escape' || portalTarget?.closest('[inert]')) return;
      // A dialog above the slide closes before the label.
      const dialog =
        event.target instanceof Element &&
        event.target.closest('[role="dialog"]');
      if (dialog && !dialog.contains(portalTarget)) return;
      // One press closes the label and leaves what is around it open.
      event.preventDefault();
      event.stopPropagation();
      closeLabel();
    };
    window.addEventListener('keydown', handleEscape, true);
    return () => window.removeEventListener('keydown', handleEscape, true);
  }, [isOpen, portalTarget]);

  /**
   * Find container div in ImageEditor to portal labels into
   * Retrieved with imageId
   */
  useEffect(() => {
    const interval = setInterval(() => {
      const el = slideElement(parentEditor, `image-labels-${imageId}`);
      if (el) {
        setPortalTarget(el);
        clearInterval(interval);
      }
    }, 50);
    return () => clearInterval(interval);
  }, []);

  // Get the target DOM node
  if (portalTarget) {
    return createPortal(
      <>
        <Stack
          data-testid="directive-image-label"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          direction="row"
          sx={{
            border: 1,
            borderColor: 'divider',
            backgroundColor: 'background.paper',
            borderRadius: 16,
            position: 'absolute',
            left: pos[0],
            top: pos[1],
          }}
        >
          <ButtonIcon
            name="Image Marker"
            props={{
              'aria-expanded': isOpen,
              'aria-label': isOpen
                ? 'Hide label content'
                : 'Show label content',
              onClick: (event) => {
                event.stopPropagation();
                handleToggle(event);
              },
            }}
          >
            {isOpen ? (
              <CircleMinus
                aria-hidden
                size={controlSizes.icon}
                color="var(--rc-warning)"
              />
            ) : (
              <CirclePlus
                aria-hidden
                size={controlSizes.icon}
                color="var(--rc-warning)"
              />
            )}
          </ButtonIcon>
          {!readOnly && !isPlayback && isHovered && (
            <IconButton
              aria-label="delete"
              onClick={(e) => {
                e.preventDefault();
                editor.update(() => {
                  lexicalNode?.remove();
                });
              }}
            >
              <Trash2 aria-hidden size={controlSizes.icon} />
            </IconButton>
          )}
          {!isOpen && titleAlert}
        </Stack>
        {/* disablePortal prevents breaking theme and layout */}
        <Popper
          ref={popperRef}
          open={isOpen}
          anchorEl={anchorEl}
          autoFocus={true}
          placement={placement}
          transition
          sx={{ zIndex: 2 }}
          disablePortal
          keepMounted
        >
          {({ TransitionProps }) => (
            <Fade {...TransitionProps} timeout={350}>
              <Stack
                direction="column"
                sx={{
                  maxWidth: maxWidth,
                  maxHeight: maxHeight,
                  backgroundColor: 'background.paper',
                  borderRadius: 2,
                  borderColor: themedDividerColor,
                  borderStyle: 'solid',
                  borderWidth: 1,
                }}
              >
                {/* title editor */}
                <Box sx={{ padding: 2 }}>
                  <RC5NestedLexicalEditor<ImageLabelDirectiveNode>
                    ownsBlock
                    singleLine
                    getContent={(node) =>
                      titleField.getContent(node.attributes.title ?? '')
                    }
                    name="title"
                    getUpdatedMdastNode={(node, paragraphChildren, refuse) => {
                      const titleStr = titleField.serialize(
                        paragraphChildren,
                        refuse,
                      );
                      if (
                        titleStr === undefined ||
                        titleStr === (node.attributes.title ?? '')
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
                      'aria-label': 'Image label title',
                    }}
                  />
                  {isOpen && titleAlert}
                </Box>
                <Divider sx={{ paddingTop: 0, marginBottom: 0 }} />
                {/* content editor */}
                <Box
                  sx={{
                    width: '100%',
                    height: '100%',
                    overflow: 'auto',
                    padding: 2,
                  }}
                >
                  <RC5NestedLexicalEditor<ContainerDirective>
                    ownsBlock
                    block={true}
                    getContent={(node) => {
                      return node.children;
                    }}
                    name="content"
                    getUpdatedMdastNode={(node, children: any) => ({
                      ...node,
                      children,
                    })}
                    contentEditableProps={{
                      'aria-label': theTitle
                        ? `${theTitle} label content`
                        : 'Image label content',
                    }}
                  />
                </Box>
              </Stack>
            </Fade>
          )}
        </Popper>
      </>,
      portalTarget, // Render the children into the portalTarget DOM node
    );
  }

  /**
   * Render blank, no target found
   */
  return (
    <Box
      sx={{
        margin: 0,
        padding: 0,
        position: 'relative',
        ...sxProps,
      }}
    />
  );
};
