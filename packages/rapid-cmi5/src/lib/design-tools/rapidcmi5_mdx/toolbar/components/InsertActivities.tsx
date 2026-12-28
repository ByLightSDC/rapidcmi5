import { usePublisher } from '@mdxeditor/gurx';
import { ContainerDirective } from 'mdast-util-directive';
import { insertActivityDirective$ } from '../../plugins/Activity';
import {
  RC5ActivityTypeEnum,
  getActivityTypeFromDisplayName,
} from '@rapid-cmi5/cmi5-build-common';
import {
  getDefaultData,
  debugLogError,
  getDefaultContentWidth,
  jsonFormatSpaces,
  useTimeStampUUID,
} from '@rapid-cmi5/ui';

/** Activities whose progress is stored under cmi5QuizId, with their id prefix */
const activityIdPrefixes: Partial<Record<RC5ActivityTypeEnum, string>> = {
  [RC5ActivityTypeEnum.quiz]: 'quiz',
  [RC5ActivityTypeEnum.ctf]: 'ctf',
  [RC5ActivityTypeEnum.codeRunner]: 'code-runner',
};

/**
 * Gives the action that inserts an activity.
 * For this to work, you need to have the `directives` plugin enabled with the {@link ActivityDirectiveDescriptor} configured.
 */
export const useInsertActivity = () => {
  const insertActivity = usePublisher(insertActivityDirective$);
  const { generateId } = useTimeStampUUID();

  return (activityLabel: RC5ActivityTypeEnum) => {
    let jsonStr = getDefaultData(activityLabel);

    if (!jsonStr) {
      debugLogError('No JSON found for activity ' + activityLabel);
      return;
    }

    // Activities on one slide must not share an id, or they share progress.
    const idPrefix = activityIdPrefixes[activityLabel];
    if (idPrefix) {
      jsonStr = JSON.stringify(
        { ...JSON.parse(jsonStr), cmi5QuizId: `${idPrefix}-${generateId()}` },
        null,
        jsonFormatSpaces,
      );
    }

    const data = {
      type: 'code' as const,
      lang: 'json',
      value: jsonStr,
    };

    insertActivity({
      type: 'containerDirective',
      attributes: { contentWidth: getDefaultContentWidth(activityLabel) },
      name: getActivityTypeFromDisplayName(activityLabel),
      children: [data],
    } as ContainerDirective);
  };
};
