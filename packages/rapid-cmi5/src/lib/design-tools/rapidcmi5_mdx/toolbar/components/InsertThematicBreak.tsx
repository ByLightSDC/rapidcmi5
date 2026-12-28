import { usePublisher } from '@mdxeditor/gurx';
import { insertThematicBreak$ } from '@mdxeditor/editor';

import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';

/**
 * A toolbar button that allows the user to insert a thematic break (rendered as an HR HTML element).
 * For this button to work, you need to have the `thematicBreakPlugin` plugin enabled.
 * @group Toolbar Components
 */
export const InsertThematicBreak = () => {
  const insertThematicBreak = usePublisher(insertThematicBreak$);

  return (
    <MUIButtonWithTooltip
      title="Insert Thematic Break"
      aria-label="insert-thematic-break"
      onClick={() => {
        insertThematicBreak();
      }}
    >
      <HorizontalRuleIcon fontSize="small" />
    </MUIButtonWithTooltip>
  );
};
