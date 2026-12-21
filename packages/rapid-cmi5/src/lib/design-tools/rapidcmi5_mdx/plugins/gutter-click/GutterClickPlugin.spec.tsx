import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  LexicalEditor,
} from 'lexical';
import { useState } from 'react';
import { GutterClickHandler } from './GutterClickPlugin';

jest.mock('@rapid-cmi5/ui', () => ({
  resolveLessonThemeCSS: () => null,
  useCoursePresentation: () => ({ rc5Theme: undefined }),
}));

function CaptureEditor({
  onEditor,
}: {
  onEditor: (editor: LexicalEditor) => void;
}) {
  const [editor] = useLexicalComposerContext();
  onEditor(editor);
  return null;
}

function Editor({
  onReady,
}: {
  onReady: (editor: LexicalEditor, showRoot: () => void) => void;
}) {
  const [rootShown, setRootShown] = useState(false);
  return (
    <LexicalComposer
      initialConfig={{
        namespace: 'gutter',
        onError: (error) => {
          throw error;
        },
        editorState: () => {
          $getRoot().append(
            $createParagraphNode().append($createTextNode('First block')),
          );
        },
      }}
    >
      <CaptureEditor
        onEditor={(editor) => onReady(editor, () => setRootShown(true))}
      />
      <GutterClickHandler />
      {rootShown && <ContentEditable />}
    </LexicalComposer>
  );
}

it('moves the caret to the nearest block on a margin click when the root mounts after render', async () => {
  let editor: LexicalEditor | undefined;
  let showRoot: (() => void) | undefined;
  render(
    <Editor
      onReady={(readyEditor, show) => {
        editor = readyEditor;
        showRoot = show;
      }}
    />,
  );
  expect(editor?.getRootElement()).toBeNull();

  act(() => showRoot?.());
  const root = editor?.getRootElement();
  if (!root) throw new Error('The editor root did not mount');

  // The document has no layout here, so every rectangle is empty and any
  // click to the right of zero lands in the margin beside the content column.
  fireEvent.mouseDown(root, { clientX: 40, clientY: 5 });

  await waitFor(() => {
    const caret = editor?.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return null;
      const node = selection.anchor.getNode();
      return { text: node.getTextContent(), offset: selection.anchor.offset };
    });
    expect(caret).toEqual({ text: 'First block', offset: 11 });
  });
});
