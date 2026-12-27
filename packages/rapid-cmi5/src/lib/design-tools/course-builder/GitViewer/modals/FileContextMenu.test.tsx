import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import FileContextMenu from './FileContextMenu';

const folder = { id: 'maps', name: 'maps', parent: null, children: [] };

it.each(['the field', 'the check button'])(
  'does not press the button that opened the menu when Enter in %s ends a rename',
  (place) => {
    const rename = jest.fn();
    const createFolder = jest.fn();
    function FolderRow() {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      return (
        <div onContextMenu={(event) => setAnchor(event.currentTarget)}>
          <button onClick={createFolder}>Create Folder</button>
          <FileContextMenu
            anchorEl={anchor}
            onClose={() => setAnchor(null)}
            element={folder}
            onRename={rename}
            onDelete={jest.fn()}
            onCopy={jest.fn()}
            onPaste={jest.fn()}
          />
        </div>
      );
    }
    render(<FolderRow />);
    const button = screen.getByText('Create Folder');
    act(() => button.focus());
    fireEvent.contextMenu(button);
    fireEvent.click(screen.getByTestId('EditIcon'));
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: 'charts' } });

    // A browser sends the rest of an Enter press to the element that has the focus
    // by then, and a button takes that as a click. A held key sends more of them.
    const start =
      place === 'the field'
        ? field
        : screen.getByTestId('CheckIcon').closest('button');
    act(() => start?.focus());
    for (const repeat of [false, true]) {
      const target = repeat ? button : (start as HTMLElement);
      const isTaken = !fireEvent.keyDown(target, { key: 'Enter', repeat });
      if (!isTaken && document.activeElement)
        fireEvent.click(document.activeElement);
    }

    expect(rename).toHaveBeenCalledWith('charts', folder);
    expect(document.activeElement).toBe(button);
    expect(createFolder).not.toHaveBeenCalled();
  },
);
