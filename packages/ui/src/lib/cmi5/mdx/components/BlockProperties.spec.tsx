import { fireEvent, render, screen } from '@testing-library/react';
import { BlockPropertiesContext } from './BlockProperties';
import DeleteIconButton from './DeleteIconButton';

it('offers only the selected block’s delete command in Properties', () => {
  const actions = document.createElement('div');
  document.body.append(actions);
  const first = jest.fn();
  const second = jest.fn();
  const { unmount } = render(
    <BlockPropertiesContext.Provider
      value={{ selected: 'second', target: null, actions, show: jest.fn() }}
    >
      <DeleteIconButton blockKey="first" onDelete={first} />
      <DeleteIconButton blockKey="second" onDelete={second} />
    </BlockPropertiesContext.Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Delete block' }));
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole('button', { name: 'delete' })).toHaveLength(2);
  unmount();
  actions.remove();
});
