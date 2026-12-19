import { markdownProcessingError$ as editorCell } from '@mdxeditor/editor';
import { markdownProcessingError$ } from './vars';

// The real package is untranspiled ESM that Jest cannot load here, and the
// shared mock in setupTests.js has no error cell, so this spec supplies one.
jest.mock('@mdxeditor/editor', () => ({
  __esModule: true,
  Cell: jest.fn((value) => ({ value })),
  markdownProcessingError$: { owner: 'mdxeditor' },
}));

describe('markdownProcessingError$', () => {
  it('is the cell that mdxeditor publishes import errors to', () => {
    expect(editorCell).toBeDefined();
    expect(markdownProcessingError$).toBe(editorCell);
  });
});
