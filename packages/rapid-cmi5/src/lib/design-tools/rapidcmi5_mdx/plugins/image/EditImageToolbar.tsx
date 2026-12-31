import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useCellValues, usePublisher } from '@mdxeditor/gurx';
import { readOnly$ } from '@mdxeditor/editor';
import { $getNodeByKey } from 'lexical';

import { Paper, Stack } from '@mui/material';
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  MapPin,
  Palette,
  Settings2,
  Trash2,
  Type,
  CirclePlus,
} from 'lucide-react';

import { $getLinkAround } from './pictureLink';
import { openEditImageDialog$ } from './index';
import { useEffect, useState } from 'react';

import { useSignalEffect } from '@preact/signals-react';
import {
  clickImageTextPosition$,
  clickPosition$,
  isLabelDropping$,
  isTextDropping$,
  AlignmentToolbarControls,
  ToolButton,
  controlSizes,
} from '@rapid-cmi5/ui';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import type {
  MdxJsxAttribute,
  MdxJsxExpressionAttribute,
} from 'mdast-util-mdx-jsx';
import { $isImageNode } from './ImageNode';

import { StyleDialog } from './StyleDialog';
import { getTextAttribute, withAttribute } from '../mediaContent';

export interface EditImageToolbarProps {
  isStyleDialogOpen: boolean;
  setIsStyleDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  nodeKey: string;
  imageSource: string;
  initialImagePath: string | null;
  title: string;
  alt: string;
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[];
  width?: number | string;
  height?: number | string;
  href?: string;
  contentWidth?: ContentWidthEnum;
  textAlign?: 'left' | 'center' | 'right';
}

export function EditImageToolbar({
  isStyleDialogOpen,
  setIsStyleDialogOpen,
  nodeKey,
  imageSource,
  initialImagePath,
  title,
  alt,
  rest,
  width,
  height,
  href,
  contentWidth,
  textAlign,
}: EditImageToolbarProps): JSX.Element {
  const [readOnly] = useCellValues(readOnly$);
  const [editor] = useLexicalComposerContext();
  const openEditImageDialog = usePublisher(openEditImageDialog$);

  const [isMarking, setIsMarking] = useState(false);
  const [isTextDropping, setIsTextDropping] = useState(false);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  const [isAlignOpen, setIsAlignOpen] = useState(false);

  /**
   * Set marker position to follow mouse
   * @param e
   */
  const handleMouseMove = (e: MouseEvent) => {
    setPosition({ x: e.clientX, y: e.clientY });
  };

  /**
   * Listen for mouse move
   * Store mouse position when Label/Marker button is clicked
   * clickPosition is used from ImageEditor to avoid dropping marker on the Add Marker button since the button is positioned inside the image area
   * set a flag when label is being dropped
   * @param e
   */
  const handleDragLabelStart = (e: React.MouseEvent<HTMLButtonElement>) => {
    window.removeEventListener('mousemove', handleMouseMove);
    window.addEventListener('mousemove', handleMouseMove);
    clickPosition$.value = [e?.clientX, e?.clientY];
    isLabelDropping$.value = true;
  };

  /**
   * Clean up mouse move listener
   */
  useEffect(() => {
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, []);

  /**
   * Listen for flag and update internal React state
   */
  useSignalEffect(() => {
    setIsMarking(isLabelDropping$.value);
    if (isLabelDropping$.value === false) {
      clickPosition$.value = [-1, -1];
    }
  });

  /**
   * Listen for mouse move
   * Store mouse position when text button is clicked
   * clickPosition is used from ImageEditor to avoid dropping marker on the Add Marker button since the button is positioned inside the image area
   * set a flag when label is being dropped
   * @param e
   */
  const handlePlaceTextStart = (e: React.MouseEvent<HTMLButtonElement>) => {
    window.removeEventListener('mousemove', handleMouseMove);
    window.addEventListener('mousemove', handleMouseMove);
    clickImageTextPosition$.value = [e?.clientX, e?.clientY];
    isTextDropping$.value = true;
  };
  /**
   * Listen for text being dropped and update internal React state
   */
  useSignalEffect(() => {
    setIsTextDropping(isTextDropping$.value);
    if (isTextDropping$.value === false) {
      clickImageTextPosition$.value = [-1, -1];
    }
  });

  return (
    <>
      <Paper
        variant="outlined"
        sx={{ position: 'absolute', right: 0, top: 0, zIndex: 1 }}
      >
        <Stack direction="row">
          <ToolButton
            compact
            Icon={Settings2}
            label="edit"
            hint="Image settings"
            disabled={readOnly}
            onClick={() => {
              openEditImageDialog({
                nodeKey: nodeKey,
                initialValues: {
                  src: initialImagePath ?? '',
                  resolvedSrc: imageSource, // blob/resolved URL for natural dimension loading
                  title,
                  altText: alt,
                  rest: rest,
                  width, // undefined if 'inherit'
                  height, // undefined if 'inherit'
                  href:
                    href ??
                    editor.read(() =>
                      $getLinkAround($getNodeByKey(nodeKey))?.getURL(),
                    ),
                },
              });
            }}
          />
          <ToolButton
            compact
            Icon={Palette}
            label="edit styles"
            hint="Image styles"
            disabled={readOnly}
            onClick={() => setIsStyleDialogOpen(true)}
          />
          <ToolButton
            compact
            Icon={
              textAlign === 'right'
                ? AlignRight
                : textAlign === 'center'
                  ? AlignCenter
                  : AlignLeft
            }
            label="toggle alignment"
            pressed={isAlignOpen}
            disabled={readOnly}
            onClick={() => setIsAlignOpen((current) => !current)}
          />
          <ToolButton
            compact
            Icon={MapPin}
            label="Add Label"
            disabled={readOnly}
            onClick={handleDragLabelStart}
          />
          <ToolButton
            compact
            Icon={Type}
            label="Add Text"
            disabled={readOnly}
            onClick={handlePlaceTextStart}
          />
          <ToolButton
            compact
            Icon={Trash2}
            label="Delete image"
            disabled={readOnly}
            onClick={(event) => {
              event.preventDefault();
              editor.update(() => {
                $getNodeByKey(nodeKey)?.remove();
              });
            }}
          />
        </Stack>
        {isAlignOpen && (
          <AlignmentToolbarControls
            currentAlignment={textAlign ?? 'left'}
            onAlignmentChange={(value) => {
              editor.update(() => {
                const node = $getNodeByKey(nodeKey);
                if ($isImageNode(node)) {
                  // The attribute is left out for the default place.
                  const align = value === 'left' ? '' : value;
                  node.setRest(
                    withAttribute(node.getRest(), 'textAlign', align),
                  );
                }
              });
            }}
            disabled={readOnly}
          />
        )}
      </Paper>
      {isTextDropping && (
        <div
          style={{
            position: 'fixed',
            top: position.y,
            left: position.x,
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
          }}
        >
          <Type size={controlSizes.icon} />
        </div>
      )}

      {isMarking && (
        <div
          style={{
            position: 'fixed',
            top: position.y,
            left: position.x,
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
            zIndex: 1,
          }}
        >
          <CirclePlus size={controlSizes.icon} />
        </div>
      )}
      <StyleDialog
        imageSource={imageSource}
        isOpen={isStyleDialogOpen}
        style={getTextAttribute(rest, 'style')}
        setIsStyleDialogOpen={setIsStyleDialogOpen}
        contentWidth={contentWidth}
        onSave={(style, newContentWidth) => {
          editor.update(() => {
            const node = $getNodeByKey(nodeKey);
            if (!$isImageNode(node)) return;
            const current = node.getRest();
            const next = withAttribute(
              withAttribute(current, 'style', style),
              'contentWidth',
              newContentWidth ?? '',
            );
            if (next !== current) node.setRest(next);
          });
        }}
      />
    </>
  );
}
