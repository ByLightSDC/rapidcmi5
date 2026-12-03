import LinearProgress, {
  LinearProgressProps,
} from '@mui/material/LinearProgress';
import Box from '@mui/material/Box';
import { useSelector } from 'react-redux';
import { courseAUProgressSel } from '../redux/auReducer';
import { SxProps } from '@mui/system';

function LinearProgressWithLabel(
  props: LinearProgressProps & {
    fillColor?: string;
    completeFillColor?: string;
    sxProps?: SxProps;
    textProps?: SxProps;
    value: number;
  },
) {
  return (
    <Box
      data-testid="player-progress-bar"
      data-progress={String(Math.round(props.value))}
    >
      <Box
        sx={{
          width: '100%',
          color:
            props.value === 100
              ? (props.completeFillColor ?? 'success')
              : (props.fillColor ?? 'primary'),
        }}
      >
        <LinearProgress
          variant="determinate"
          aria-label="Course Progress"
          {...props}
          sx={{
            borderRadius: 5,
            color: 'inherit',
            height: 10,
            ...props.sxProps,
          }}
        />
      </Box>
      {/* The figure sits under the bar as a small caption. The number and the word
          are separate elements so the number can still be read on its own. */}
      <Box
        aria-hidden="true"
        sx={{
          paddingTop: '6px',
          // "typography" brings in the theme font; without it this plain box
          // falls back to the browser's default serif.
          typography: 'caption',
          fontSize: '12px',
          lineHeight: 1.2,
          opacity: 0.75,
          color: 'text.primary',
          ...props.textProps,
        }}
      >
        <span data-testid="player-progress-label">{`${Math.round(props.value)}%`}</span>{' '}
        complete
      </Box>
    </Box>
  );
}

export default function ProgressBar({
  fillColor,
  completeFillColor,
  sxProps,
  textProps,
}: {
  fillColor?: string;
  completeFillColor?: string;
  sxProps?: SxProps;
  textProps?: SxProps;
}) {
  const courseAUProgress = useSelector(courseAUProgressSel);
  const auProgress = courseAUProgress?.progress?.auProgress ?? 0;

  return (
    <Box
      sx={{
        padding: '12px 20px 14px 20px',
      }}
    >
      <LinearProgressWithLabel
        fillColor={fillColor}
        completeFillColor={completeFillColor}
        sxProps={sxProps}
        textProps={textProps}
        value={auProgress}
      />
    </Box>
  );
}
