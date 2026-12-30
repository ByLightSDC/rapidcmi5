import { tableDefaults, tablePreview } from '../../../../styles/theme/tables';
import React, { useEffect, useState } from 'react';
import parse from 'inline-style-parser';

import { Box, Stack, FormControlLabel, Switch } from '@mui/material';
import { SelectorMainUi } from '../../../../inputs/selectors/selectors';
import ModalDialog from '../../../../modals/ModalDialog';
import {
  BlockWidthControl,
  BLOCK_WIDTH_INHERIT,
  BlockWidthValue,
} from '../shared/BlockAppearanceForm';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import {
  StyleNumber,
  StyleColor,
  StylePanels,
  StylePanel,
} from '../shared/StyleFields';
import { productTokens } from '../../../../styles/theme/tokens';

interface TableStyleProps {
  isOpen: boolean;
  style: string;
  tableHProperties?: Record<string, any>;
  contentWidth?: ContentWidthEnum;
  setTableStyle: (style: string) => void;
  setStripedRows: (
    enabled: boolean,
    oddColor: string,
    evenColor: string,
  ) => void;
  onContentWidthSave: (contentWidth: ContentWidthEnum | undefined) => void;
  setIsStyleDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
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
 * If a number string has a unit of 'px' at the end, remove the unit.
 */
const removeUnit = (numberWithUnit: string) => {
  let unitlessNumberString = numberWithUnit;
  const pxIndex = numberWithUnit.indexOf('px');
  if (pxIndex !== -1) {
    unitlessNumberString = numberWithUnit.substring(0, pxIndex);
  }
  return unitlessNumberString;
};

export const TableStyleDialog: React.FC<TableStyleProps> = ({
  isOpen,
  style,
  tableHProperties,
  contentWidth,
  setTableStyle,
  setStripedRows,
  onContentWidthSave,
  setIsStyleDialogOpen,
}) => {
  // --- Border State ---
  const [borderStyle, setBorderStyle] = useState<string>('solid');
  const [borderWidth, setBorderWidth] = useState<number>(0);
  const [borderColor, setBorderColor] = useState<string>(tableDefaults.border);
  const [borderRadius, setBorderRadius] = useState<number>(0);

  // --- Drop Shadow State ---
  const [shadowX, setShadowX] = useState<number>(0);
  const [shadowY, setShadowY] = useState<number>(0);
  const [shadowBlur, setShadowBlur] = useState<number>(0);
  const [shadowColor, setShadowColor] = useState<string>(tableDefaults.border);

  // --- Striped Rows State ---
  const [stripedEnabled, setStripedEnabled] = useState<boolean>(false);
  const [stripeOddColor, setStripeOddColor] = useState<string>(
    tableDefaults.odd,
  );
  const [stripeEvenColor, setStripeEvenColor] = useState<string>(
    tableDefaults.even,
  );

  // --- Content Width State ---
  const [blockWidthValue, setBlockWidthValue] = useState<BlockWidthValue>(
    contentWidth ?? BLOCK_WIDTH_INHERIT,
  );

  useEffect(() => {
    setBlockWidthValue(contentWidth ?? BLOCK_WIDTH_INHERIT);
  }, [contentWidth, isOpen]);

  // Parse the style string and populate local state
  useEffect(() => {
    // Reset defaults
    setBorderWidth(1);
    setBorderStyle('solid');
    setBorderColor(tableDefaults.border);
    setBorderRadius(0);
    setShadowX(0);
    setShadowY(0);
    setShadowBlur(0);
    setShadowColor(tableDefaults.border);

    // Parse striped rows from hProperties
    const hp = tableHProperties || {};
    setStripedEnabled(hp['data-striped'] === 'true');
    setStripeOddColor(hp['data-stripe-odd'] || tableDefaults.odd);
    setStripeEvenColor(hp['data-stripe-even'] || tableDefaults.even);

    if (!style) return;

    const styles = parse(style);

    let foundBorder = false;

    styles.forEach((s: any) => {
      if (s.type === 'declaration') {
        // --- Border Parsing ---
        if (s.property === 'border-width') {
          const numberValue = parseFloat(removeUnit(s.value));
          setBorderWidth(numberValue);
          foundBorder = true;
        } else if (s.property === 'border-color') {
          setBorderColor(s.value);
          foundBorder = true;
        } else if (s.property === 'border-style') {
          setBorderStyle(s.value);
          foundBorder = true;
        } else if (s.property === 'border-radius') {
          const numberValue = parseFloat(removeUnit(s.value));
          setBorderRadius(numberValue);
        } else if (s.property === 'border') {
          // The shorthand combines the width, style and colour.
          const parts = s.value.split(/\s+/);
          parts.forEach((part: string) => {
            if (part.endsWith('px'))
              setBorderWidth(parseFloat(removeUnit(part)));
            else if (part.startsWith('#') || part.startsWith('rgb'))
              setBorderColor(part);
            else if (BorderStyles.includes(part)) setBorderStyle(part);
          });
          foundBorder = true;
        }
        // --- Shadow Parsing ---
        else if (s.property === 'box-shadow') {
          // Basic parser for "Xpx Ypx Blurpx Color"
          const parts = s.value.match(
            /(-?\d+(\.\d+)?)px\s+(-?\d+(\.\d+)?)px\s+(\d+(\.\d+)?)px\s+(.+)/,
          );
          if (parts) {
            setShadowX(parseFloat(parts[1]));
            setShadowY(parseFloat(parts[3]));
            setShadowBlur(parseFloat(parts[5]));
            setShadowColor(parts[7].trim());
          }
        }
      }
    });

    if (!foundBorder) setBorderWidth(1);
  }, [style, tableHProperties]);

  const handleStyleSubmit = () => {
    let styleString = '';

    // --- Border CSS ---
    if (borderWidth >= 0) {
      styleString += `border-width: ${borderWidth}px; `;
      styleString += `border-style: ${borderStyle}; `;
      styleString += `border-color: ${borderColor}; `;
    }

    // --- Radius CSS ---
    if (borderRadius !== 0) {
      styleString += `border-radius: ${borderRadius}px; `;
      styleString += `border-collapse: separate; `;
      styleString += `border-spacing: 0; `;
      styleString += `overflow: hidden; `;
    }

    // --- Shadow CSS ---
    if (shadowX !== 0 || shadowY !== 0 || shadowBlur !== 0) {
      styleString += `box-shadow: ${shadowX}px ${shadowY}px ${shadowBlur}px ${shadowColor}; `;
    }

    setTableStyle(styleString);
    setStripedRows(stripedEnabled, stripeOddColor, stripeEvenColor);
    onContentWidthSave(
      blockWidthValue === BLOCK_WIDTH_INHERIT ? undefined : blockWidthValue,
    );
    setIsStyleDialogOpen(false);
  };

  const handleStyleCancel = () => {
    setIsStyleDialogOpen(false);
  };

  // Generate dynamic styles for the preview table
  const previewTableStyle: React.CSSProperties = {
    width: tablePreview.width,
    backgroundColor: productTokens.surface.light.canvas,
    color: productTokens.surface.light.text,
    // Apply Border
    borderWidth: `${borderWidth}px`,
    borderStyle: borderStyle,
    borderColor: borderColor,
    // Apply Radius & Clipping
    borderRadius: borderRadius > 0 ? `${borderRadius}px` : undefined,
    borderCollapse: borderRadius > 0 ? 'separate' : 'collapse',
    borderSpacing: 0,
    overflow: borderRadius > 0 ? 'hidden' : undefined,
    // Apply Shadow
    boxShadow:
      shadowX !== 0 || shadowY !== 0 || shadowBlur !== 0
        ? `${shadowX}px ${shadowY}px ${shadowBlur}px ${shadowColor}`
        : undefined,
  };

  return (
    <ModalDialog
      title="Edit Table Style"
      maxWidth="md"
      buttons={['Cancel', 'Apply']}
      inset
      dialogProps={{ open: isOpen, fullWidth: true }}
      handleAction={(index) => {
        if (index === 0) handleStyleCancel();
        else handleStyleSubmit();
      }}
    >
      <StylePanels>
        <StylePanel title="Alternating row colors">
          <FormControlLabel
            control={
              <Switch
                data-dialog-focus
                checked={stripedEnabled}
                onChange={(e) => setStripedEnabled(e.target.checked)}
              />
            }
            label="Enable alternating row colors"
          />
          {stripedEnabled && (
            <Stack spacing={2}>
              <StyleColor
                label="Odd rows (1st, 3rd…)"
                value={stripeOddColor}
                onChange={setStripeOddColor}
              />
              <StyleColor
                label="Even rows (2nd, 4th…)"
                value={stripeEvenColor}
                onChange={setStripeEvenColor}
              />
            </Stack>
          )}
        </StylePanel>
        <StylePanel title="Style preview">
          <Box
            sx={{
              width: '100%',
              bgcolor: 'action.hover',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              minHeight: tablePreview.minHeight,
              borderRadius: 1,
              border: 1,
              borderColor: 'divider',
            }}
          >
            <table style={previewTableStyle}>
              <thead>
                <tr>
                  <th
                    style={{
                      padding: tablePreview.cell,
                      borderBottom: tablePreview.divider,
                      borderRight: tablePreview.divider,
                    }}
                  >
                    Header A
                  </th>
                  <th
                    style={{
                      padding: tablePreview.cell,
                      borderBottom: tablePreview.divider,
                    }}
                  >
                    Header B
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td
                    style={{
                      backgroundColor: stripedEnabled
                        ? stripeOddColor
                        : undefined,
                      padding: tablePreview.cell,
                      borderRight: tablePreview.divider,
                    }}
                  >
                    Row 1
                  </td>
                  <td
                    style={{
                      backgroundColor: stripedEnabled
                        ? stripeOddColor
                        : undefined,
                      padding: tablePreview.cell,
                    }}
                  >
                    Row 1
                  </td>
                </tr>
                <tr>
                  <td
                    style={{
                      backgroundColor: stripedEnabled
                        ? stripeEvenColor
                        : undefined,
                      padding: tablePreview.cell,
                      borderRight: tablePreview.divider,
                    }}
                  >
                    Row 2
                  </td>
                  <td
                    style={{
                      backgroundColor: stripedEnabled
                        ? stripeEvenColor
                        : undefined,
                      padding: tablePreview.cell,
                    }}
                  >
                    Row 2
                  </td>
                </tr>
                <tr>
                  <td
                    style={{
                      backgroundColor: stripedEnabled
                        ? stripeOddColor
                        : undefined,
                      padding: tablePreview.cell,
                      borderRight: tablePreview.divider,
                    }}
                  >
                    Row 3
                  </td>
                  <td
                    style={{
                      backgroundColor: stripedEnabled
                        ? stripeOddColor
                        : undefined,
                      padding: tablePreview.cell,
                    }}
                  >
                    Row 3
                  </td>
                </tr>
              </tbody>
            </table>
          </Box>
        </StylePanel>
        <StylePanel title="Border">
          <StyleNumber
            label="Border width"
            value={borderWidth}
            min={0}
            max={20}
            onChange={setBorderWidth}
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
            onSelect={setBorderStyle}
          />
          <StyleNumber
            label="Border radius"
            value={borderRadius}
            min={0}
            max={50}
            onChange={setBorderRadius}
          />
        </StylePanel>
        <StylePanel title="Drop shadow">
          <StyleNumber
            label="Offset X"
            value={shadowX}
            min={-50}
            max={50}
            onChange={setShadowX}
            limitInput={false}
          />
          <StyleNumber
            label="Offset Y"
            value={shadowY}
            min={-50}
            max={50}
            onChange={setShadowY}
            limitInput={false}
          />
          <StyleNumber
            label="Blur radius"
            value={shadowBlur}
            min={0}
            max={50}
            onChange={setShadowBlur}
            limitInput={false}
          />
          <StyleColor
            label="Shadow color"
            value={shadowColor}
            onChange={setShadowColor}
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
