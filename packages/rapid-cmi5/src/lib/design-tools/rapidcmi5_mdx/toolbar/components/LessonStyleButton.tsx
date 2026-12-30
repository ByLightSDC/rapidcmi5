import { useCellValue, usePublisher } from '@mdxeditor/gurx';
import { DRAWER_TYPE, drawerMode$, stylesShowSeq$ } from './drawers';
import { ToolButton } from '@rapid-cmi5/ui';
import { Palette } from 'lucide-react';

/**
 * Toolbar button to toggle Lesson Style Drawer
 */
export const LessonStyleButton = () => {
  const changeViewMode = usePublisher(drawerMode$);
  const publishShowSeq = usePublisher(stylesShowSeq$);
  const showSeq = useCellValue(stylesShowSeq$);
  const handleClick = () => {
    changeViewMode(DRAWER_TYPE.STYLES);
    publishShowSeq(showSeq + 1);
  };

  return (
    <ToolButton
      Icon={Palette}
      label="Course Appearance"
      onClick={handleClick}
    />
  );
};
