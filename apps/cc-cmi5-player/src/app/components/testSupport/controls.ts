import { jest } from '@jest/globals';

// Load the real controls without the editor plugins that Jest cannot parse.
const lib = '../../../../../../packages/ui/src/lib';
const load = (path: string) =>
  jest.requireActual<Record<string, unknown>>(`${lib}/${path}`);
export const controls = {
  ...load('styles/theme'),
  ...load('inputs/buttons/ToolButton'),
  ...load('layout/PanelTitle'),
  ...load('modals/ModalDialog'),
};
