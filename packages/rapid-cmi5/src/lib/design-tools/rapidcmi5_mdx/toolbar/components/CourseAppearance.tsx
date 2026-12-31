import { useContext } from 'react';
import { useSelector } from 'react-redux';
import {
  Slider,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import Grid from '@mui/material/Grid2';
import { Ellipsis } from 'lucide-react';
import { EditorIcon, propertiesLayout } from '@rapid-cmi5/ui';
import {
  BlockPaddingEnum,
  ContentWidthEnum,
  DefaultAlignmentEnum,
} from '@rapid-cmi5/cmi5-build-common';
import {
  blockPaddingDescriptions,
  contentWidthDescriptions,
  defaultAlignmentLabels,
} from '../../drawers/constants';
import { RC5Context } from '../../../../state/course/RC5Context';
import { courseDataCache } from '../../../../state/store/courseBuilderReducer';

export function CourseAppearance({ disabled = false }: { disabled?: boolean }) {
  const courseTheme = useSelector(courseDataCache)?.courseTheme;
  const { changeCourseTheme } = useContext(RC5Context);
  const {
    contentWidth = ContentWidthEnum.None,
    blockPadding = BlockPaddingEnum.None,
    blockPaddingCustomValue: customPadding = 16,
    defaultAlignment = DefaultAlignmentEnum.Left,
    defaultActivityAlignment = DefaultAlignmentEnum.Center,
  } = courseTheme ?? {};
  return (
    <Stack spacing={2}>
      <div>
        <Typography
          component="h3"
          sx={{ ...propertiesLayout.fieldLabel, mb: 1 }}
        >
          Content Width
        </Typography>
        <ToggleButtonGroup
          aria-label="Content Width"
          disabled={disabled}
          value={contentWidth}
          exclusive
          onChange={(_, value) => {
            if (value !== null)
              changeCourseTheme({ ...courseTheme, contentWidth: value });
          }}
          size="small"
          fullWidth
        >
          <ToggleButton value={ContentWidthEnum.None}>None</ToggleButton>
          <ToggleButton value={ContentWidthEnum.Small}>S</ToggleButton>
          <ToggleButton value={ContentWidthEnum.Medium}>M</ToggleButton>
          <ToggleButton value={ContentWidthEnum.Large}>L</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {contentWidthDescriptions.get(contentWidth)}
        </Typography>
      </div>

      <div>
        <Typography
          component="h3"
          sx={{ ...propertiesLayout.fieldLabel, mb: 1 }}
        >
          Block Padding
        </Typography>
        <ToggleButtonGroup
          aria-label="Block Padding"
          disabled={disabled}
          value={blockPadding}
          exclusive
          onChange={(_, value) => {
            if (value !== null)
              changeCourseTheme({ ...courseTheme, blockPadding: value });
          }}
          size="small"
          fullWidth
        >
          <ToggleButton value={BlockPaddingEnum.None}>None</ToggleButton>
          <ToggleButton value={BlockPaddingEnum.Small}>S</ToggleButton>
          <ToggleButton value={BlockPaddingEnum.Medium}>M</ToggleButton>
          <ToggleButton value={BlockPaddingEnum.Large}>L</ToggleButton>
          <ToggleButton
            value={BlockPaddingEnum.Custom}
            aria-label="Custom padding"
          >
            <EditorIcon as={Ellipsis} small />
          </ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {blockPaddingDescriptions.get(blockPadding)}
        </Typography>
        {blockPadding === BlockPaddingEnum.Custom && (
          <>
            <Typography variant="body2" sx={{ mt: 1 }}>
              Top and Bottom
            </Typography>
            <Grid container alignItems="center" spacing={2}>
              <Grid size={9}>
                <Slider
                  aria-label="Top and Bottom"
                  disabled={disabled}
                  value={customPadding}
                  onChange={(_, value) => {
                    if (typeof value === 'number')
                      changeCourseTheme({
                        ...courseTheme,
                        blockPaddingCustomValue: value,
                      });
                  }}
                  min={0}
                  max={64}
                  step={4}
                />
              </Grid>
              <Grid size={3}>
                <Typography variant="body2" textAlign="center">
                  {customPadding}
                </Typography>
              </Grid>
            </Grid>
          </>
        )}
      </div>

      <div>
        <Typography
          component="h3"
          sx={{ ...propertiesLayout.fieldLabel, mb: 1 }}
        >
          Text Alignment
        </Typography>
        <ToggleButtonGroup
          aria-label="Text Alignment"
          disabled={disabled}
          value={defaultAlignment}
          exclusive
          onChange={(_, value) => {
            if (value !== null)
              changeCourseTheme({ ...courseTheme, defaultAlignment: value });
          }}
          size="small"
          fullWidth
        >
          <ToggleButton value={DefaultAlignmentEnum.Left}>Left</ToggleButton>
          <ToggleButton value={DefaultAlignmentEnum.Center}>
            Center
          </ToggleButton>
          <ToggleButton value={DefaultAlignmentEnum.Right}>Right</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {defaultAlignmentLabels.get(defaultAlignment) ?? 'Left'} align text
        </Typography>
      </div>
      <div>
        <Typography
          component="h3"
          sx={{ ...propertiesLayout.fieldLabel, mb: 1 }}
        >
          Activity Alignment
        </Typography>
        <ToggleButtonGroup
          aria-label="Activity Alignment"
          disabled={disabled}
          value={defaultActivityAlignment}
          exclusive
          onChange={(_, value) => {
            if (value !== null)
              changeCourseTheme({
                ...courseTheme,
                defaultActivityAlignment: value,
              });
          }}
          size="small"
          fullWidth
        >
          <ToggleButton value={DefaultAlignmentEnum.Left}>Left</ToggleButton>
          <ToggleButton value={DefaultAlignmentEnum.Center}>
            Center
          </ToggleButton>
          <ToggleButton value={DefaultAlignmentEnum.Right}>Right</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {defaultAlignmentLabels.get(defaultActivityAlignment) ?? 'Center'}{' '}
          align activities
        </Typography>
      </div>
    </Stack>
  );
}
