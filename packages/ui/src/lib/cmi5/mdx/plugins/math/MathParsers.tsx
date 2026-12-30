import type { ComponentProps } from 'react';

/** Inline math must not introduce a paragraph inside its parent text. */
export const inlineMathParser = () => {
  const inline = (props: ComponentProps<'span'>) => <span {...props} />;
  return { p: inline, span: inline };
};
