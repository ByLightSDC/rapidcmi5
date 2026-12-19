// This must be the cell that mdxeditor publishes import errors to. A separate
// cell would never be set, and the rich text view would accept unsaved edits.
export { markdownProcessingError$ } from '@mdxeditor/editor';
