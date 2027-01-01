import { claude } from './claude';
import { codex } from './codex';
import type { Assistant } from './connection';

export const assistants: readonly Assistant[] = [codex, claude];
