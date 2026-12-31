import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ActionMenu } from '@rapid-cmi5/ui';
import type { ILessonNode } from '../../../../state/course/lessonNode';
import { Renamer } from './Renamer';

const save = jest.fn();
const slide = { name: 'Slide 1' } as ILessonNode;

function SlideRow() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  return (
    <>
      <button onClick={(event) => setMenu(event.currentTarget)}>
        slide options
      </button>
      {menu && (
        <ActionMenu
          label="Slide options"
          anchorEl={menu}
          onClose={() => setMenu(null)}
          groups={[
            {
              items: [
                {
                  id: 'rename',
                  label: 'Rename Slide',
                  onSelect: () => setAnchor(menu),
                },
              ],
            },
          ]}
        />
      )}
      {anchor && (
        <Renamer
          anchor={anchor}
          element={slide}
          onClose={() => setAnchor(null)}
          onSave={save}
        />
      )}
    </>
  );
}

function startRename() {
  render(<SlideRow />);
  const options = screen.getByText('slide options');
  act(() => options.focus());
  fireEvent.click(options);
  fireEvent.click(screen.getByText('Rename Slide'));
  const field = screen.getByRole('textbox');
  fireEvent.change(field, { target: { value: 'Revised' } });
  return { options, field };
}

// A browser sends the rest of an Enter press to the element that has the focus
// by then, and a button takes that as a click.
function pressEnter(target: HTMLElement, repeat = false) {
  const isTaken = !fireEvent.keyDown(target, { key: 'Enter', repeat });
  if (!isTaken && document.activeElement)
    fireEvent.click(document.activeElement);
}

afterEach(() => jest.clearAllMocks());

it.each(['', '   '])(
  'keeps the name field open for a blank value %p',
  (value) => {
    const { field } = startRename();
    fireEvent.change(field, { target: { value } });
    pressEnter(field);
    expect(save).not.toHaveBeenCalled();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const message = screen.getByText('Enter a name.');
    expect(message.getAttribute('role')).toBe('alert');
    expect(
      document.getElementById(field.getAttribute('aria-describedby') ?? ''),
    ).toBe(message);
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: 'Revised' } });
    pressEnter(field);
    expect(save).toHaveBeenCalledWith('Revised', slide);
  },
);

it.each([
  ['Enter', (field: HTMLElement) => pressEnter(field)],
  [
    'the check button',
    () => fireEvent.click(screen.getByRole('button', { name: 'Save name' })),
  ],
])('saves with %s and leaves the options menu closed', (_, confirm) => {
  const { options, field } = startRename();
  confirm(field);

  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith('Revised', slide);
  expect(screen.queryByText('Rename Slide')).toBeNull();
  expect(document.activeElement).toBe(options);
});

it.each(['the field', 'the check button'])(
  'leaves the options menu closed until Enter in %s is let go',
  (place) => {
    const { options, field } = startRename();
    const [check] = screen.getAllByRole('button');
    const target = place === 'the field' ? field : check;
    act(() => target.focus());
    pressEnter(target);
    expect(save).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(options);

    pressEnter(options, true);
    expect(screen.queryByText('Rename Slide')).toBeNull();
    fireEvent.keyDown(options, { key: 'Shift' });
    pressEnter(options, true);
    expect(screen.queryByText('Rename Slide')).toBeNull();

    fireEvent.keyUp(options, { key: 'Enter' });
    pressEnter(options);
    expect(screen.getByText('Rename Slide')).toBeTruthy();
  },
);
