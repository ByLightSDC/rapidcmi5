import {
  FileCode,
  Flag,
  ListChecks,
  Server,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { controlSizes } from '../../../styles/theme/controls';

export enum RapidIconKey {
  activity,
  delete,
  configure,
  scenario,
  codeRunner,
  ctf,
  quiz,
}

const icons = {
  [RapidIconKey.activity]: <ListChecks aria-hidden size={controlSizes.icon} />,
  [RapidIconKey.ctf]: <Flag aria-hidden size={controlSizes.icon} />,
  [RapidIconKey.codeRunner]: <FileCode aria-hidden size={controlSizes.icon} />,
  [RapidIconKey.quiz]: <ListChecks aria-hidden size={controlSizes.icon} />,
  [RapidIconKey.scenario]: <Server aria-hidden size={controlSizes.icon} />,
  [RapidIconKey.delete]: <Trash2 aria-hidden size={controlSizes.icon} />,
  [RapidIconKey.configure]: (
    <SlidersHorizontal aria-hidden size={controlSizes.icon} />
  ),
};

export const rapidIconFor = (iconKey: RapidIconKey) => {
  return icons[iconKey];
};
