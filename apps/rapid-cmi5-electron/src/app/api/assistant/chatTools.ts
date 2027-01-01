import type { ToolName } from '../mcp/tools';

/** The name under which an assistant of the chat knows the tools of the app. */
export const CHAT_SERVER = 'rapidcmi5';

/** The tools of the chat. A tool that is added later stays out until somebody decides about it. */
export const chatTools: readonly ToolName[] = [
  'rc5_get_outline',
  'rc5_read_slide',
  'rc5_read_current_slide',
  'rc5_update_current_slide',
  'rc5_get_directive_format',
  'rc5_propose_outline',
  'rc5_write_slide',
  'rc5_find_lab',
];

/** What the author reads while the assistant uses a tool. A suggestion has an event of its own. */
export function labelOf(tool: ToolName, slide?: string): string | undefined {
  switch (tool) {
    case 'rc5_propose_outline':
      return 'Preparing the lesson plan';
    case 'rc5_find_lab':
      return 'Looking for labs';
    case 'rc5_write_slide':
      return 'Writing the suggested slides';
    case 'rc5_get_outline':
      return 'Reading the course outline';
    case 'rc5_read_slide':
      return slide ? `Reading the slide “${slide}”` : 'Reading another slide';
    case 'rc5_read_current_slide':
      return 'Reading this slide';
    case 'rc5_get_directive_format':
      return 'Looking up how to write a block';
    default:
      return undefined;
  }
}
