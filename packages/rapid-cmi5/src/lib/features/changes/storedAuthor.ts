import { emailProblem } from '@rapid-cmi5/cmi5-build-common';
import { NAME_GROUP_OPT } from '@rapid-cmi5/ui';
import type { GitConfigType } from '../../services/git/types';

/** Gives the author that the project stores, unless a commit would refuse it. */
export function storedAuthor({ authorName, authorEmail }: GitConfigType) {
  return authorName &&
    NAME_GROUP_OPT.isValidSync(authorName) &&
    authorEmail &&
    !emailProblem(authorEmail)
    ? { name: authorName, email: authorEmail }
    : undefined;
}
