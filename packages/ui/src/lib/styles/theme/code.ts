import { formLayout } from './forms';
import { productTokens } from './tokens';

/** CodeMirror draws completion lists and diagnostics in both source and block editors. */
export const codeVariables = {
  '--rc-inline-code-ink': '#eeeeee',
  '--rc-inline-code-background': '#272822',
  '--rc-language-width': '140px',
  '--rc-language-height': `${formLayout.shortControlHeight}px`,
  '--rc-code-tooltip': productTokens.surface.light.panel,
  '--rc-code-ink': '#000000',
  '--rc-code-border': '1px solid #ccc',
  '--rc-code-shadow': '0 2px 8px rgba(0, 0, 0, 0.1)',
  '--rc-code-radius': formLayout.fieldRadius,
  '--rc-code-inset': '6px 10px',
  '--rc-code-width': '400px',
  '--rc-code-error': '#b00020',
  '--rc-code-warning': '#b88600',
};
