import { tableDefaults, tablePreview } from '../../../../styles/theme/tables';
import React, { useState } from 'react';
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

function readStyle(style: string) {
  const values = {
    borderStyle: 'solid',
    borderWidth: 0,
    borderColor: String(tableDefaults.border),
    borderRadius: 0,
    shadowX: 0,
    shadowY: 0,
    shadowBlur: 0,
    shadowColor: String(tableDefaults.border),
  };
  if (!style) return values;
  const styles = parse(style);

  styles.forEach((s) => {
    if (s.type === 'declaration' && s.property && s.value) {
      // --- Border Parsing ---
      if (s.property === 'border-width') {
        const numberValue = parseFloat(removeUnit(s.value));
        values.borderWidth = numberValue;
      } else if (s.property === 'border-color') {
        values.borderColor = s.value;
      } else if (s.property === 'border-style') {
        values.borderStyle = s.value;
      } else if (s.property === 'border-radius') {
        const numberValue = parseFloat(removeUnit(s.value));
        values.borderRadius = numberValue;
      } else if (s.property === 'border') {
        // The shorthand combines the width, style and colour.
        const parts = s.value.split(/\s+/);
        parts.forEach((part: string) => {
          if (part.endsWith('px'))
            values.borderWidth = parseFloat(removeUnit(part));
          else if (part.startsWith('#') || part.startsWith('rgb'))
            values.borderColor = part;
          else if (BorderStyles.includes(part)) values.borderStyle = part;
        });
      }
      // --- Shadow Parsing ---
      else if (s.property === 'box-shadow') {
        // Basic parser for "Xpx Ypx Blurpx Color"
        const parts = s.value.match(
          /(-?\d+(\.\d+)?)px\s+(-?\d+(\.\d+)?)px\s+(\d+(\.\d+)?)px\s+(.+)/,
        );
        if (parts) {
          values.shadowX = parseFloat(parts[1]);
          values.shadowY = parseFloat(parts[3]);
          values.shadowBlur = parseFloat(parts[5]);
          values.shadowColor = parts[7].trim();
        }
      }
    }
  });

  return values;
}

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
  const [initial] = useState(() => readStyle(style));
  const [draft, setDraft] = useState(initial);
  const {
    borderStyle,
    borderWidth,
    borderColor,
    borderRadius,
    shadowX,
    shadowY,
    shadowBlur,
    shadowColor,
  } = draft;
  const stripes = tableHProperties?.['data-striped'] === 'true';
  const odd = tableHProperties?.['data-stripe-odd'] || tableDefaults.odd;
  const even = tableHProperties?.['data-stripe-even'] || tableDefaults.even;
  const [stripedEnabled, setStripedEnabled] = useState(stripes);
  const [stripeOddColor, setStripeOddColor] = useState<string>(odd);
  const [stripeEvenColor, setStripeEvenColor] = useState<string>(even);
  const [blockWidthValue, setBlockWidthValue] = useState<BlockWidthValue>(
    contentWidth ?? BLOCK_WIDTH_INHERIT,
  );

  const handleStyleSubmit = () => {
    let styleString = '';

    // --- Border CSS ---
    if (borderWidth > 0) {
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

    if (
      Object.entries(draft).some(
        ([key, value]) => Reflect.get(initial, key) !== value,
      )
    )
      setTableStyle(styleString);
    if (
      stripedEnabled !== stripes ||
      (stripedEnabled && (stripeOddColor !== odd || stripeEvenColor !== even))
    ) {
      setStripedRows(stripedEnabled, stripeOddColor, stripeEvenColor);
    }
    const width =
      blockWidthValue === BLOCK_WIDTH_INHERIT ? undefined : blockWidthValue;
    if (width !== contentWidth) onContentWidthSave(width);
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
            onChange={(value) => setDraft({ ...draft, borderWidth: value })}
          />
          <StyleColor
            label="Border color"
            value={borderColor}
            onChange={(value) => setDraft({ ...draft, borderColor: value })}
          />
          <SelectorMainUi
            label="Border style"
            defaultValue={borderStyle}
            options={BorderStyles}
            onSelect={(value) => setDraft({ ...draft, borderStyle: value })}
          />
          <StyleNumber
            label="Border radius"
            value={borderRadius}
            min={0}
            max={50}
            onChange={(value) => setDraft({ ...draft, borderRadius: value })}
          />
        </StylePanel>
        <StylePanel title="Drop shadow">
          <StyleNumber
            label="Offset X"
            value={shadowX}
            min={-50}
            max={50}
            onChange={(value) => setDraft({ ...draft, shadowX: value })}
            limitInput={false}
          />
          <StyleNumber
            label="Offset Y"
            value={shadowY}
            min={-50}
            max={50}
            onChange={(value) => setDraft({ ...draft, shadowY: value })}
            limitInput={false}
          />
          <StyleNumber
            label="Blur radius"
            value={shadowBlur}
            min={0}
            max={50}
            onChange={(value) => setDraft({ ...draft, shadowBlur: value })}
            limitInput={false}
          />
          <StyleColor
            label="Shadow color"
            value={shadowColor}
            onChange={(value) => setDraft({ ...draft, shadowColor: value })}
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
