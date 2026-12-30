import { useCellValue, usePublisher } from '@mdxeditor/gurx';
import { animationDrawerOpen$ } from '../../plugins/animation';
import { ToolButton } from '@rapid-cmi5/ui';
import { Clapperboard } from 'lucide-react';
import { animationShowSeq$ } from './drawers';

/**
 * Toolbar button to open animation drawer (always opens, never toggles off)
 */
export const InsertAnimation = () => {
  const publishOpen = usePublisher(animationDrawerOpen$);
  const publishShowSeq = usePublisher(animationShowSeq$);
  const showSeq = useCellValue(animationShowSeq$);

  const handleClick = () => {
    publishOpen(true);
    publishShowSeq(showSeq + 1);
  };

  return (
    <ToolButton
      Icon={Clapperboard}
      label="Animation Library"
      onClick={handleClick}
    />
  );
};
