import { usePublisher } from '@mdxeditor/gurx';
import { insertCodeBlock$ } from '@mdxeditor/editor';

/** Starter diagram so the block renders immediately; authors edit via the block's Edit button. */
export const DEFAULT_MERMAID_DIAGRAM = `flowchart LR
    A[Start] --> B{Decision}
    B -->|Yes| C[Do this]
    B -->|No| D[Do that]`;

/**
 * Inserts a Mermaid diagram: a fenced code block with language "mermaid",
 * which the Mermaid code block descriptor renders as a diagram.
 */
export const useInsertMermaid = () => {
  const insertCodeBlock = usePublisher(insertCodeBlock$);

  return () =>
    insertCodeBlock({ language: 'mermaid', code: DEFAULT_MERMAID_DIAGRAM });
};
