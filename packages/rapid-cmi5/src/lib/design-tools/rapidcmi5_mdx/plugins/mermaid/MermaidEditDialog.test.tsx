/**
 * @jest-environment jsdom
 */
import { act, render, screen } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { MermaidEditDialog } from './MermaidEditDialog';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  MermaidDiagram: () => null,
  parseMermaid: async () => null,
}));

const asks = () =>
  !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

/** Replaces the diagram source through the real source editor. */
function write(text: string) {
  const view = EditorView.findFromDOM(screen.getByLabelText('Mermaid source'));
  if (!view) throw new Error('Missing source editor');
  act(() =>
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
    }),
  );
}

it('asks before the page closes only while the diagram has new text', () => {
  const code = 'graph TD; Lake-->Shore';
  const dialog = render(
    <MermaidEditDialog code={code} onSave={jest.fn()} onClose={jest.fn()} />,
  );
  expect(asks()).toBe(false);
  write(`${code}; Shore-->Bridge`);
  expect(asks()).toBe(true);
  write(code);
  expect(asks()).toBe(false);

  write('graph TD; Lake-->Tower');
  dialog.unmount();
  expect(asks()).toBe(false);
});
