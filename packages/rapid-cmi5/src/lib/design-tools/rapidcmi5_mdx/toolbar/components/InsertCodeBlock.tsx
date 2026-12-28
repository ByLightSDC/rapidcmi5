import { usePublisher } from '@mdxeditor/gurx';

import IntegrationInstructionsIcon from '@mui/icons-material/IntegrationInstructions';

import { insertCodeBlock$ } from '@mdxeditor/editor';
import { MUIButtonWithTooltip } from './MUIButtonWithTooltip';

/**
 * A toolbar button that allows the user to insert a fenced code block.
 * Once the code block is focused, you can construct a special code block toolbar for it, using the {@link ConditionalContents} primitive.
 * See the {@link ConditionalContents} documentation for an example.
 *
 * @group Toolbar Components
 */
export const InsertCodeBlock = () => {
  const insertCodeBlock = usePublisher(insertCodeBlock$);

  return (
    <MUIButtonWithTooltip
      title="Insert Code Block"
      aria-label="insert-code-block"
      onClick={() => {
        insertCodeBlock({});
      }}
    >
      <IntegrationInstructionsIcon fontSize="small" />
    </MUIButtonWithTooltip>
  );
};
