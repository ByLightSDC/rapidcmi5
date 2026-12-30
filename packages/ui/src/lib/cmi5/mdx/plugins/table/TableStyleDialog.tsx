import { tableDefaults, tablePreview } from '../../../../styles/theme/tables';
import React, { useEffect, useState } from 'react';
import parse from 'inline-style-parser';

/* MUI */
import {
  FormControlLabel,
  Paper,
  Slider,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  Box,
} from '@mui/material';
import Grid from '@mui/material/Grid2';
import { MuiColorInput } from 'mui-color-input';
import { SelectorMainUi } from '../../../../inputs/selectors/selectors';
import ModalDialog from '../../../../modals/ModalDialog';
import {
  BLOCK_WIDTH_INHERIT,
  BlockWidthValue,
} from '../shared/BlockAppearanceForm';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import {
  drawerTitleStyles,
  drawerTitleVariant,
} from '../../../../styles/typography';

const contentWidthDescriptions: Record<BlockWidthValue, string> = {
  [BLOCK_WIDTH_INHERIT]: 'Use lesson-level content width setting',
  [ContentWidthEnum.None]: 'No width constraint (full editor width)',
  [ContentWidthEnum.Small]: 'Narrow content area (55% of available width)',
  [ContentWidthEnum.Medium]: 'Standard content area (75% of available width)',
  [ContentWidthEnum.Large]: 'Full width content area',
};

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

  // Handlers
  const handleBorderWidthSliderChange = (
    e: Event,
    value: number | number[],
  ) => {
    if (typeof value === 'number') setBorderWidth(value);
  };
  const handleBorderRadiusSliderChange = (
    e: Event,
    value: number | number[],
  ) => {
    if (typeof value === 'number') setBorderRadius(value);
  };

  // Shadow Handlers
  const handleShadowXChange = (e: Event, value: number | number[]) => {
    if (typeof value === 'number') setShadowX(value);
  };
  const handleShadowYChange = (e: Event, value: number | number[]) => {
    if (typeof value === 'number') setShadowY(value);
  };
  const handleShadowBlurChange = (e: Event, value: number | number[]) => {
    if (typeof value === 'number') setShadowBlur(value);
  };

  // Generate dynamic styles for the preview table
  const previewTableStyle: React.CSSProperties = {
    width: tablePreview.width,
    backgroundColor: 'white',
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
      dialogProps={{ open: isOpen, fullWidth: true }}
      sxProps={{ overflow: 'auto', maxHeight: '80vh' }}
      handleAction={(index: number) => {
        if (index === 0) handleStyleCancel();
        else handleStyleSubmit();
      }}
    >
      <div style={{ margin: 0, width: '100%', padding: tablePreview.inset }}>
        <Grid container spacing={2}>
          {/* --- ROW 1 LEFT: ALTERNATING ROW COLORS --- */}
          <Grid size={6}>
            <Paper variant="outlined" sx={{ p: 2, height: '100%' }}>
              <Stack spacing={2}>
                <Typography variant="h6">Alternating Row Colors</Typography>

                <FormControlLabel
                  control={
                    <Switch
                      checked={stripedEnabled}
                      onChange={(e) => setStripedEnabled(e.target.checked)}
                    />
                  }
                  label="Enable alternating row colors"
                />

                <Box sx={{ visibility: stripedEnabled ? 'visible' : 'hidden' }}>
                  <Grid container spacing={2}>
                    <Grid size={6}>
                      <Stack spacing={1}>
                        <Typography variant="caption">
                          Odd rows (1st, 3rd…)
                        </Typography>
                        <MuiColorInput
                          format="hex"
                          value={stripeOddColor}
                          onChange={setStripeOddColor}
                          isAlphaHidden={true}
                          fullWidth
                        />
                      </Stack>
                    </Grid>
                    <Grid size={6}>
                      <Stack spacing={1}>
                        <Typography variant="caption">
                          Even rows (2nd, 4th…)
                        </Typography>
                        <MuiColorInput
                          format="hex"
                          value={stripeEvenColor}
                          onChange={setStripeEvenColor}
                          isAlphaHidden={true}
                          fullWidth
                        />
                      </Stack>
                    </Grid>
                  </Grid>
                </Box>
              </Stack>
            </Paper>
          </Grid>

          {/* --- ROW 1 RIGHT: STYLE PREVIEW --- */}
          <Grid size={6}>
            <Paper variant="outlined" sx={{ p: 2, height: '100%' }}>
              <Stack spacing={2}>
                <Typography variant="h6">Style Preview</Typography>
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
              </Stack>
            </Paper>
          </Grid>

          {/* --- ROW 2 LEFT: BORDER --- */}
          <Grid size={6}>
            <Paper variant="outlined" sx={{ p: 2, height: '100%' }}>
              <Stack spacing={2}>
                <Typography variant="h6">Border</Typography>

                {/* Border Width */}
                <Grid
                  container
                  alignItems="center"
                  spacing={2}
                  sx={{ width: '100%' }}
                >
                  <Grid size={2}>
                    <Typography variant="caption">Width</Typography>
                  </Grid>
                  <Grid size={6}>
                    <Slider
                      size={'small'}
                      value={borderWidth}
                      onChange={handleBorderWidthSliderChange}
                      min={0}
                      max={20}
                      step={1}
                    />
                  </Grid>
                  <Grid size={4}>
                    <TextField
                      margin="dense"
                      type="number"
                      value={borderWidth}
                      fullWidth
                      size="small"
                      slotProps={{
                        input: { inputProps: { step: 1, min: 0, max: 20 } },
                      }}
                      onChange={(e) => setBorderWidth(Number(e.target.value))}
                    />
                  </Grid>
                </Grid>

                {/* Border Color */}
                <Grid
                  container
                  alignItems="center"
                  spacing={2}
                  sx={{ width: '100%' }}
                >
                  <Grid size={2}>
                    <Typography variant="caption">Color</Typography>
                  </Grid>
                  <Grid size={10}>
                    <MuiColorInput
                      format="hex"
                      value={borderColor}
                      onChange={setBorderColor}
                      isAlphaHidden={true}
                      fullWidth
                    />
                  </Grid>
                </Grid>

                {/* Border Style */}
                <Grid
                  container
                  alignItems="center"
                  spacing={2}
                  sx={{ width: '100%' }}
                >
                  <Grid size={2}>
                    <Typography variant="caption">Style</Typography>
                  </Grid>
                  <Grid size={10}>
                    <SelectorMainUi
                      defaultValue={borderStyle}
                      options={BorderStyles}
                      onSelect={setBorderStyle}
                    />
                  </Grid>
                </Grid>

                {/* Border Radius */}
                <Grid
                  container
                  alignItems="center"
                  spacing={2}
                  sx={{ width: '100%' }}
                >
                  <Grid size={2}>
                    <Typography variant="caption">Radius</Typography>
                  </Grid>
                  <Grid size={6}>
                    <Slider
                      size={'small'}
                      value={borderRadius}
                      onChange={handleBorderRadiusSliderChange}
                      min={0}
                      max={50}
                      step={1}
                    />
                  </Grid>
                  <Grid size={4}>
                    <TextField
                      margin="dense"
                      type="number"
                      value={borderRadius}
                      fullWidth
                      size="small"
                      slotProps={{
                        input: { inputProps: { step: 1, min: 0, max: 50 } },
                      }}
                      onChange={(e) => setBorderRadius(Number(e.target.value))}
                    />
                  </Grid>
                </Grid>
              </Stack>
            </Paper>
          </Grid>

          {/* --- ROW 2 RIGHT: DROP SHADOW --- */}
          <Grid size={6}>
            <Paper variant="outlined" sx={{ p: 2, height: '100%' }}>
              <Stack spacing={2}>
                <Typography variant="h6">Drop Shadow</Typography>

                {/* Shadow X */}
                <Grid
                  container
                  alignItems="center"
                  spacing={2}
                  sx={{ width: '100%' }}
                >
                  <Grid size={2}>
                    <Typography variant="caption">Offset X</Typography>
                  </Grid>
                  <Grid size={6}>
                    <Slider
                      size={'small'}
                      value={shadowX}
                      onChange={handleShadowXChange}
                      min={-50}
                      max={50}
                      step={1}
                    />
                  </Grid>
                  <Grid size={4}>
                    <TextField
                      margin="dense"
                      type="number"
                      value={shadowX}
                      fullWidth
                      size="small"
                      onChange={(e) => setShadowX(Number(e.target.value))}
                    />
                  </Grid>
                </Grid>

                {/* Shadow Y */}
                <Grid
                  container
                  alignItems="center"
                  spacing={2}
                  sx={{ width: '100%' }}
                >
                  <Grid size={2}>
                    <Typography variant="caption">Offset Y</Typography>
                  </Grid>
                  <Grid size={6}>
                    <Slider
                      size={'small'}
                      value={shadowY}
                      onChange={handleShadowYChange}
                      min={-50}
                      max={50}
                      step={1}
                    />
                  </Grid>
                  <Grid size={4}>
                    <TextField
                      margin="dense"
                      type="number"
                      value={shadowY}
                      fullWidth
                      size="small"
                      onChange={(e) => setShadowY(Number(e.target.value))}
                    />
                  </Grid>
                </Grid>

                {/* Shadow Blur */}
                <Grid
                  container
                  alignItems="center"
                  spacing={2}
                  sx={{ width: '100%' }}
                >
                  <Grid size={2}>
                    <Typography variant="caption">Blur</Typography>
                  </Grid>
                  <Grid size={6}>
                    <Slider
                      size={'small'}
                      value={shadowBlur}
                      onChange={handleShadowBlurChange}
                      min={0}
                      max={50}
                      step={1}
                    />
                  </Grid>
                  <Grid size={4}>
                    <TextField
                      margin="dense"
                      type="number"
                      value={shadowBlur}
                      fullWidth
                      size="small"
                      onChange={(e) => setShadowBlur(Number(e.target.value))}
                    />
                  </Grid>
                </Grid>

                {/* Shadow Color */}
                <Grid
                  container
                  alignItems="center"
                  spacing={2}
                  sx={{ width: '100%' }}
                >
                  <Grid size={2}>
                    <Typography variant="caption">Color</Typography>
                  </Grid>
                  <Grid size={10}>
                    <MuiColorInput
                      format="hex"
                      value={shadowColor}
                      onChange={setShadowColor}
                      isAlphaHidden={true}
                      fullWidth
                    />
                  </Grid>
                </Grid>
              </Stack>
            </Paper>
          </Grid>

          {/* --- CONTENT WIDTH --- */}
          <Grid size={12}>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography
                variant={drawerTitleVariant}
                sx={{ ...drawerTitleStyles, mb: 1 }}
              >
                Content Width
              </Typography>
              <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                <ToggleButtonGroup
                  value={blockWidthValue}
                  exclusive
                  onChange={(_, val: BlockWidthValue | null) => {
                    if (val !== null) setBlockWidthValue(val);
                  }}
                  size="small"
                  sx={{ width: '60%' }}
                >
                  <ToggleButton value={BLOCK_WIDTH_INHERIT} sx={{ flex: 1 }}>
                    Lesson
                  </ToggleButton>
                  <ToggleButton value={ContentWidthEnum.None} sx={{ flex: 1 }}>
                    None
                  </ToggleButton>
                  <ToggleButton value={ContentWidthEnum.Small} sx={{ flex: 1 }}>
                    S
                  </ToggleButton>
                  <ToggleButton
                    value={ContentWidthEnum.Medium}
                    sx={{ flex: 1 }}
                  >
                    M
                  </ToggleButton>
                  <ToggleButton value={ContentWidthEnum.Large} sx={{ flex: 1 }}>
                    L
                  </ToggleButton>
                </ToggleButtonGroup>
              </Box>
              <Typography variant="body2" sx={{ mt: 0.5, textAlign: 'center' }}>
                {contentWidthDescriptions[blockWidthValue]}
              </Typography>
            </Paper>
          </Grid>
        </Grid>
      </div>
    </ModalDialog>
  );
};
