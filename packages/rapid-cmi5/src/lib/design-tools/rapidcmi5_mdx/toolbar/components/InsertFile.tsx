import { usePublisher } from '@mdxeditor/gurx';

import { insertActivityDirective$ } from '../../plugins/Activity';
import { ContainerDirective } from 'mdast-util-directive';
import { getDefaultData } from '@rapid-cmi5/ui';
import { RC5ActivityTypeEnum } from '@rapid-cmi5/cmi5-build-common';

/** Gives the action that inserts files for the learner to download. */
export const useInsertFile = () => {
  const insertActivity = usePublisher(insertActivityDirective$);

  return () => {
    insertActivity({
      type: 'containerDirective',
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
