import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpContext } from '../context';
import { registerPing } from './ping';
import { registerListProjects } from './listProjects';
import { registerListCourses } from './listCourses';
import { registerGetCourse } from './getCourse';
import { registerReadCurrentSlide } from './readCurrentSlide';
import { registerUpdateCurrentSlide } from './updateCurrentSlide';
import { registerGetDirectiveFormat } from './getDirectiveFormat';
import { registerGetOutline } from './getOutline';
import { registerReadSlide } from './readSlide';

import { registerLessonTools } from './lesson';

const tools = {
  rc5_ping: registerPing,
  rc5_list_projects: registerListProjects,
  rc5_list_courses: registerListCourses,
  rc5_get_course: registerGetCourse,
  rc5_get_outline: registerGetOutline,
  rc5_read_slide: registerReadSlide,
  rc5_read_current_slide: registerReadCurrentSlide,
  rc5_update_current_slide: registerUpdateCurrentSlide,
  rc5_get_directive_format: registerGetDirectiveFormat,
};
export type ToolName =
  | keyof typeof tools
  | 'rc5_propose_outline'
  | 'rc5_find_lab'
  | 'rc5_write_slide';

const isTool = (name: string): name is ToolName => name in tools;

/** Gives a server all tools, or those that the policy of the context names. */
export function registerAllTools(server: McpServer, ctx: McpContext): void {
  const { policy } = ctx;
  if (policy?.lesson) registerLessonTools(server, policy.lesson);
  for (const [name, register] of Object.entries(tools)) {
    const tool = register(server, ctx);
    if (!policy || !isTool(name)) continue;
    if (!policy.tools.includes(name)) {
      tool.remove();
      continue;
    }
    const run = tool.handler;
    if (typeof run !== 'function')
      throw new Error(`${name} cannot be watched.`);
    tool.handler = new Proxy(run, {
      apply: (target, self, args) =>
        policy.use(name, async () => Reflect.apply(target, self, args)),
    });
  }
}
