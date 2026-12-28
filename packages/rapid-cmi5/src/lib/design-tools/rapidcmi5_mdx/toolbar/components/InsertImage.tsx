import { openNewImageDialog$ } from '../../plugins/image';
import { usePublisher } from '@mdxeditor/gurx';
import ImageIcon from '@mui/icons-material/Image';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';

/**
 * This toolbar button allows the user to insert an image from either a URL
 * or a file.
 *
 * Unlike MDXEDitor's built in image plugin, this kind of image can handle extra
 * things like custom properties and being loaded from the local file system.
 *
 * For the button to work, the 'imagePlugin' must be enabled in the
 * MDXEditor.
 * @group Toolbar Components
 */
export const InsertImage = () => {
  const openNewImageDialog = usePublisher(openNewImageDialog$);

  return (
    <MUIButtonWithTooltip
      title="Insert Image"
      aria-label="insert-image"
      onClick={() => {
        openNewImageDialog();
      }}
    >
      <ImageIcon fontSize="small" />
    </MUIButtonWithTooltip>
  );
};
