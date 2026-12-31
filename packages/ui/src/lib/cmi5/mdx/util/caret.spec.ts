import { createEditor } from 'lexical';
import { placeCaretInsideDirective } from './caret';

it('leaves the cursor alone once the new block has had it', () => {
  const frames: FrameRequestCallback[] = [];
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
    frames.push(run);
    return frames.length;
  });
  const next = () => frames.splice(0).forEach((run) => run(0));
  document.body.innerHTML =
    '<div id="block"><input /></div><input id="other" />';
  const block = document.querySelector<HTMLElement>('#block');
  const editor = createEditor();
  jest.spyOn(editor, 'getElementByKey').mockReturnValue(block);
  const update = jest
    .spyOn(editor, 'update')
    .mockImplementation(() => undefined);

  placeCaretInsideDirective(editor, '1');
  next();
  expect(update).toHaveBeenCalledTimes(1);
  block?.querySelector('input')?.focus();
  next();
  document.querySelector<HTMLElement>('#other')?.focus();
  next();
  expect(update).toHaveBeenCalledTimes(1);
});
