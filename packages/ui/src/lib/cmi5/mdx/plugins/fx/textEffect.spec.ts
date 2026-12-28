import {
  EDITABLE,
  editor,
  getLexicalEditor,
  setUpEditor,
  withSlide,
} from '../../../../bugCases/editorHarness.spec.helper';

setUpEditor({
  plugins: ['directives'],
  allowedConsoleErrors: ['Parsing of the following markdown structure failed'],
});

// The editor of these cases has no plugin for images, so it cannot read this text.
const effect = (type: string) =>
  `Go to :fx[the ![map](map.png)]{type="${type}" color="#ff0000"} now`;

/** Sends a choice of the Text Fx panel to the effect and returns the slide after it. */
const choose = (type: string) =>
  withSlide(effect('box'), async ({ container, getMarkdown }) => {
    const slide = getLexicalEditor(container.querySelector(EDITABLE));
    const nodes = [...slide.getEditorState()._nodeMap.values()];
    const id = nodes.find((node) => node.getType() === 'directive')?.getKey();
    await editor.act(async () => {
      slide.dispatchCommand(editor.CHANGE_TEXT_FX, {
        attributes: { type, color: '#ff0000' },
        id,
      });
    });
    return getMarkdown();
  });

describe('a text effect whose text cannot be read', () => {
  it('keeps its text when its shape changes', async () => {
    expect(await choose('circle')).toBe(effect('circle'));
  });
});
