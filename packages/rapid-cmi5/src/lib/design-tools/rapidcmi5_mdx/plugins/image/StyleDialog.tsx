import {
  BlockWidthControl,
  StyleNumber,
  StyleColor,
  StylePanels,
  StylePanel,
  BlockWidthValue,
  BLOCK_WIDTH_INHERIT,
  ModalDialog,
  SelectorMainUi,
} from '@rapid-cmi5/ui';
import React, { ChangeEvent, useEffect, useState } from 'react';

import { Box, Stack, FormControlLabel, Checkbox } from '@mui/material';

import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import {
  getShadow,
  ImageStyle,
  readImageStyle,
  updateImageStyle,
} from './imageStyle';

function imageNumber(text: string, min: number, max: number) {
  const value = parseFloat(text);
  return value >= min && value <= max ? value : NaN;
}

interface StyleProps {
  imageSource: string;
  isOpen: boolean;
  style: string;
  onSave: (style: string, contentWidth: ContentWidthEnum | undefined) => void;
  setIsStyleDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  contentWidth?: ContentWidthEnum;
}

export const BorderStyles: string[] = [
  'solid',
  'dotted',
  'dashed',
  'double',
  'groove',
  'ridge',
  'inset',
  'outset',
  'hidden',
  'none',
];

/**
 * A modal dialog for setting inline image styles visually.
 * @param isOpen
 * @param style
 * @param onSave
 * @param setIsStyleDialogOpen
 * @constructor
 */
export const StyleDialog: React.FC<StyleProps> = ({
  imageSource,
  isOpen,
  style,
  onSave,
  setIsStyleDialogOpen,
  contentWidth,
}) => {
  // misc styles
  const [opacity, setOpacity] = useState(1);
  const [blockWidthValue, setBlockWidthValue] = useState<BlockWidthValue>(
    contentWidth ?? BLOCK_WIDTH_INHERIT,
  );
  const [isFlipVertical, setIsFlipVertical] = useState(false);
  const [isFlipHorizontal, setIsFlipHorizontal] = useState(false);

  // border styles
  const [borderStyle, setBorderStyle] = useState<string>('solid');
  const [borderWidth, setBorderWidth] = useState<number>(0);
  const [borderColor, setBorderColor] = useState<string>('#000000');
  const [borderRadius, setBorderRadius] = useState<number>(0);

  // drop shadow style
  const [dropShadowOffsetX, setDropShadowOffsetX] = useState<number>(0);
  const [dropShadowOffsetY, setDropShadowOffsetY] = useState<number>(0);
  const [dropShadowBlurRadius, setDropShadowBlurRadius] = useState<number>(0);
  const [dropShadowColor, setDropShadowColor] = useState<string>('#000000');

  // sync block width when dialog opens
  useEffect(() => {
    setBlockWidthValue(contentWidth ?? BLOCK_WIDTH_INHERIT);
  }, [contentWidth, isOpen]);

  // Show the style of the picture each time the dialog opens.
  useEffect(() => {
    if (!isOpen) return;
    const values = readImageStyle(style);
    setOpacity(values.opacity);
    setIsFlipVertical(values.isFlipVertical);
    setIsFlipHorizontal(values.isFlipHorizontal);
    setBorderStyle(values.borderStyle);
    setBorderWidth(values.borderWidth);
    setBorderColor(values.borderColor);
    setBorderRadius(values.borderRadius);
    setDropShadowOffsetX(values.shadowOffsetX);
    setDropShadowOffsetY(values.shadowOffsetY);
    setDropShadowBlurRadius(values.shadowBlurRadius);
    setDropShadowColor(values.shadowColor);
  }, [style, isOpen]);

  const handleFlipHorizontalCheckboxChange = (
    e: ChangeEvent<HTMLInputElement>,
    checked: boolean,
  ) => {
    setIsFlipHorizontal(checked);
  };

  const handleFlipVerticalCheckboxChange = (
    e: ChangeEvent<HTMLInputElement>,
    checked: boolean,
  ) => {
    setIsFlipVertical(checked);
  };

  // compute the transform for flipping
  const scaleX = isFlipHorizontal ? -1 : 1;
  const scaleY = isFlipVertical ? -1 : 1;
  const transformValue =
    isFlipHorizontal || isFlipVertical
      ? `scale(${scaleX}, ${scaleY})`
      : undefined;

  const values: ImageStyle = {
    opacity,
    isFlipVertical,
    isFlipHorizontal,
    borderStyle,
    borderWidth,
    borderColor,
    borderRadius,
    shadowOffsetX: dropShadowOffsetX,
    shadowOffsetY: dropShadowOffsetY,
    shadowBlurRadius: dropShadowBlurRadius,
    shadowColor: dropShadowColor,
  };
  const shadow = getShadow(values);

  const handleStyleSubmit = () => {
    onSave(
      updateImageStyle(style, values),
      blockWidthValue === BLOCK_WIDTH_INHERIT ? undefined : blockWidthValue,
    );
    setIsStyleDialogOpen(false);
  };

  const handleStyleCancel = () => {
    setIsStyleDialogOpen(false);
  };

  const handleBorderStyleSelect = (value: string) => {
    setBorderStyle(value);
  };

  return (
    <ModalDialog
      title="Edit Image Style"
      maxWidth="lg"
      buttons={['Cancel', 'Apply']}
      inset
      dialogProps={{ open: isOpen, fullWidth: true }}
      handleAction={(index) => {
        if (index === 0) handleStyleCancel();
        else handleStyleSubmit();
      }}
    >
      <StylePanels>
        <StylePanel title="Image">
          <StyleNumber
            label="Opacity"
            value={opacity}
            min={0}
            max={1}
            onChange={setOpacity}
            parse={imageNumber}
            step={0.1}
            initialFocus
          />

          <Stack direction="row" flexWrap="wrap">
            <FormControlLabel
              label="Flip horizontal"
              control={
                <Checkbox
                  name="flip-horizontal"
                  checked={isFlipHorizontal}
                  onChange={handleFlipHorizontalCheckboxChange}
                />
              }
            />
            <FormControlLabel
              label="Flip vertical"
              control={
                <Checkbox
                  name="flip-vertical"
                  checked={isFlipVertical}
                  onChange={handleFlipVerticalCheckboxChange}
                />
              }
            />
          </Stack>
        </StylePanel>
        <StylePanel title="Style preview">
          <Box sx={{ display: 'flex', justifyContent: 'center' }}>
            <img
              alt="Preview of the selected styles"
              width={`${77 + borderWidth * 2}px`}
              height={`${77 + borderWidth * 2}px`}
              src={imageSource}
              style={{
                objectFit: 'contain',
                // opacity
                opacity: opacity,

                // flip
                transform: transformValue ? transformValue : undefined,

                // drop shadow styles
                filter: shadow ? `drop-shadow(${shadow})` : undefined,

                // border styles
                borderStyle: borderStyle,
                borderWidth: borderWidth,
                borderColor: borderColor,
                borderRadius: borderRadius,
              }}
            />
          </Box>
        </StylePanel>
        <StylePanel title="Border">
          <StyleNumber
            label="Border width"
            value={borderWidth}
            min={0}
            max={20}
            onChange={setBorderWidth}
            parse={imageNumber}
            name="border-width"
          />
          <StyleColor
            label="Border color"
            value={borderColor}
            onChange={setBorderColor}
          />
          <SelectorMainUi
            label="Border style"
            defaultValue={borderStyle}
            options={BorderStyles}
            onSelect={handleBorderStyleSelect}
          />
          <StyleNumber
            label="Border radius"
            value={borderRadius}
            min={0}
            max={50}
            onChange={setBorderRadius}
            parse={imageNumber}
            name="border-radius"
          />
        </StylePanel>
        <StylePanel title="Drop shadow">
          <StyleNumber
            label="Offset X"
            value={dropShadowOffsetX}
            min={-20}
            max={20}
            onChange={setDropShadowOffsetX}
            parse={imageNumber}
            name="drop-shadow-offset-x"
          />
          <StyleNumber
            label="Offset Y"
            value={dropShadowOffsetY}
            min={-20}
            max={20}
            onChange={setDropShadowOffsetY}
            parse={imageNumber}
            name="drop-shadow-offset-y"
          />
          <StyleNumber
            label="Blur radius"
            value={dropShadowBlurRadius}
            min={0}
            max={20}
            onChange={setDropShadowBlurRadius}
            parse={imageNumber}
          />
          <StyleColor
            label="Shadow color"
            value={dropShadowColor}
            onChange={setDropShadowColor}
          />
        </StylePanel>
        <StylePanel wide title="Content width">
          <BlockWidthControl
            value={blockWidthValue}
            onChange={setBlockWidthValue}
          />
        </StylePanel>
      </StylePanels>
    </ModalDialog>
  );
};
