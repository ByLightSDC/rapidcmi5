import { usePublisher } from '@mdxeditor/gurx';

import { insertActivityDirective$ } from '../../plugins/Activity';
import { ContainerDirective } from 'mdast-util-directive';
import { getDefaultContentWidth, getDefaultData } from '@rapid-cmi5/ui';
import { RC5ActivityTypeEnum } from '@rapid-cmi5/cmi5-build-common';

import AttachFileIcon from '@mui/icons-material/AttachFile';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';

/** Gives the action that inserts files for the learner to download. */
export const useInsertFile = () => {
  const insertActivity = usePublisher(insertActivityDirective$);

  return () => {
    insertActivity({
      type: 'containerDirective',
      attributes: {
        contentWidth: getDefaultContentWidth(RC5ActivityTypeEnum.download),
      },
      name: 'download',
      children: [
        {
          type: 'code',
          lang: 'json',
          value: getDefaultData(RC5ActivityTypeEnum.download),
        },
      ],
    } as ContainerDirective);
  };
};

/**
 * This toolbar button allows the user to attach a file that can be downloaded
 * follows the Activity pattern which is a directive that contains json
 * MDXEditor.
 * @group Toolbar Components
 */
export const InsertFile = () => {
  const handleInsert = useInsertFile();

  return (
    <MUIButtonWithTooltip
      title="Insert File"
      aria-label="insert-file"
      onClick={() => {
        handleInsert();
      }}
    >
      <AttachFileIcon fontSize="small" />
    </MUIButtonWithTooltip>
  );
};
