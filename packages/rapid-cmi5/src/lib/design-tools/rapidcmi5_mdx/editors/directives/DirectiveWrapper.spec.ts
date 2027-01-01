import {
  editor,
  open,
  ref,
  setUpFieldEditor,
  slideEditor,
} from './fieldEditor.test.helper';

setUpFieldEditor({ asServed: true });

it('adds an animation to just the words selected in a paragraph', async () => {
  await open('Visit Lake Como today');
  const slide = slideEditor();
  await editor.act(async () => {
    slide.update(
      () => {
        const text = editor.$getRoot().getAllTextNodes()[0];
        text.select(6, 15);
      },
      { discrete: true },
    );
  });
  await editor.act(async () => {
    editor.animate(slide);
  });
  expect(ref.current?.getMarkdown()).toBe(
    'Visit :anim[Lake Como]{#anim_lake} today',
  );
});
