import { openNewVideoDialog$ } from '../../plugins/video';
import { usePublisher } from '@mdxeditor/gurx';
import VideocamIcon from '@mui/icons-material/Videocam';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';
/**
 * This toolbar button allows the user to insert a video from either a URL
 * or a file.
 *
 * For the button to work, the 'videoPlugin' must be enabled in the
 * MDXEditor.
 * @group Toolbar Components
 */
export const InsertVideo = () => {
  const openNewVideoDialog = usePublisher(openNewVideoDialog$);

  return (
    <MUIButtonWithTooltip
      title="Insert Video"
      aria-label="insert-video"
      onClick={() => {
        openNewVideoDialog();
      }}
    >
      <VideocamIcon fontSize="small" />
    </MUIButtonWithTooltip>
  );
};
