import type { Realm } from '@mdxeditor/editor';
import { openLabels$ } from './vars';

/**
 * Closes the open label of an image and tells whether there was one.
 * A click on the image closes the label first. The tool bar stays usable while
 * a label is open, because clicks on it are not checked here.
 */
export const onCheckClickOutsideImageLabel = (
  realm: Realm,
  imageId: string,
) => {
  const open = new Map(realm.getValue(openLabels$));
  if (!open.delete(imageId)) return false;
  realm.pub(openLabels$, open);
  return true;
};
