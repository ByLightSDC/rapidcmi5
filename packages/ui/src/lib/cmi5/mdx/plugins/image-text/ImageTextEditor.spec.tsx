import { act, fireEvent, render, screen } from '@testing-library/react';
import { ImageTextEditor } from './ImageTextEditor';

const mockUpdateMdastNode = jest.fn();

jest.mock('@mdxeditor/editor', () => ({
  useCellValues: () => [false, false],
  useMdastNodeUpdater: () => mockUpdateMdastNode,
}));
jest.mock('../shared/RC5NestedLexicalEditor', () => ({
  RC5NestedLexicalEditor: () => null,
}));
jest.mock('@lexical/react/LexicalComposerContext', () => ({
  useLexicalComposerContext: () => [{}],
}));

const makeNode = (text: string) => ({
  type: 'containerDirective',
  name: 'imageText',
  attributes: { imageId: 'img', x: '10', y: '20' },
  children: [{ type: 'paragraph', children: [{ type: 'text', value: text }] }],
});

const editorFor = (mdastNode: ReturnType<typeof makeNode>) => {
  const parentEditor = {
    getRootElement: () => document.querySelector('[data-testid="slide"]'),
  };
  const props = { mdastNode, lexicalNode: {}, parentEditor } as any;
  return <ImageTextEditor {...props} />;
};

const renderOverlay = (mdastNode: ReturnType<typeof makeNode>) => {
  const slide = (node: ReturnType<typeof makeNode>) => (
    <>
      {/* The same slide can be open in the editor behind Preview. */}
      <div className="mdxeditor">
        <div id="image-labels-img" data-testid="behind" />
      </div>
      <div className="mdxeditor">
        <div data-testid="slide">
          <div id="image-labels-img" data-testid="layer" />
          {editorFor(node)}
        </div>
      </div>
    </>
  );
  const view = render(slide(mdastNode));
  // The overlay renders into the image layer once its polling timer finds it.
  act(() => {
    jest.advanceTimersByTime(50);
  });
  fireEvent.mouseEnter(screen.getByTestId('directive-image-text'));
  const update = (node: ReturnType<typeof makeNode>) =>
    view.rerender(slide(node));
  const handle = screen.getByTestId('DragIndicatorIcon').closest('button')!;
  return { handle, update };
};

describe('ImageTextEditor', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUpdateMdastNode.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('follows a replacement image layer', async () => {
    renderOverlay(makeNode('A'));
    const layer = screen.getByTestId('layer');
    const next = layer.cloneNode(false);
    await act(async () => {
      layer.replaceWith(next);
    });
    expect(next.childNodes).toHaveLength(1);
  });

  it('draws the text in its own slide', () => {
    renderOverlay(makeNode('A'));
    expect(screen.getByTestId('layer').childElementCount).toBe(1);
    expect(screen.getByTestId('behind').childElementCount).toBe(0);
  });

  it('keeps text typed before the drag and writes only the new position', () => {
    const { handle, update } = renderOverlay(makeNode('A'));
    update(makeNode('B'));

    fireEvent.mouseDown(handle, { clientX: 10, clientY: 20 });
    fireEvent.mouseMove(window, { clientX: 30, clientY: 30 });
    fireEvent.mouseUp(window);

    expect(mockUpdateMdastNode).toHaveBeenCalledTimes(1);
    expect(mockUpdateMdastNode).toHaveBeenCalledWith({
      ...makeNode('B'),
      attributes: { imageId: 'img', x: '30', y: '30' },
    });
  });

  it('keeps text that is saved while the drag is in progress', () => {
    const { handle, update } = renderOverlay(makeNode('A'));

    fireEvent.mouseDown(handle);
    update(makeNode('B'));
    fireEvent.mouseUp(window);

    expect(mockUpdateMdastNode).toHaveBeenCalledTimes(1);
    expect(mockUpdateMdastNode).toHaveBeenCalledWith(makeNode('B'));
  });

  it.each([
    ['is loaded', 200],
    ['cannot be loaded', 0],
  ])(
    'keeps the height in a sideways drag when the image %s',
    (_name, naturalWidth) => {
      const { handle } = renderOverlay(makeNode('A'));
      const image = document.createElement('img');
      image.id = 'img';
      // An image that cannot be loaded is only as large as its placeholder.
      const size = naturalWidth || 16;
      image.getBoundingClientRect = () =>
        ({ left: 0, top: 0, right: size, bottom: size }) as DOMRect;
      Object.defineProperty(image, 'complete', { value: true });
      Object.defineProperty(image, 'naturalWidth', { value: naturalWidth });
      screen.getByTestId('slide').append(image);

      fireEvent.mouseDown(handle, { clientX: 15, clientY: 25 });
      fireEvent.mouseMove(window, { clientX: 95, clientY: 25 });
      fireEvent.mouseUp(window);
      image.remove();

      expect(mockUpdateMdastNode).toHaveBeenCalledWith({
        ...makeNode('A'),
        attributes: { imageId: 'img', x: '90', y: '20' },
      });
    },
  );
});
