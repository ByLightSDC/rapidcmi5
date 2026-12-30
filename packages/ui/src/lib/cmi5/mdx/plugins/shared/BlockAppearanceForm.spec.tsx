import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ContentWidthEnum } from '@rapid-cmi5/cmi5-build-common';
import { BlockAppearanceForm } from './BlockAppearanceForm';
import { BlockPropertiesContext } from '../../components/BlockProperties';

const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

it('applies each pane choice once and follows the stored width on Undo', () => {
  const save = jest.fn();
  const target = document.createElement('aside');
  document.body.append(target);
  const fields = (selected: string | null, width?: ContentWidthEnum) => (
    <BlockPropertiesContext.Provider
      value={{ selected, target: selected ? target : null, show: jest.fn() }}
    >
      {['tabs', 'grid'].map((key) => (
        <BlockAppearanceForm
          key={key}
          blockKey={key}
          currentContentWidth={key === 'tabs' ? width : undefined}
          onClose={jest.fn()}
          open={false}
          onSave={(value) => save(key, value)}
        />
      ))}
    </BlockPropertiesContext.Provider>
  );
  const { rerender, unmount } = render(fields('tabs'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Apply')).toBeNull();
  expect(screen.queryByText('Cancel')).toBeNull();
  click('S');
  expect(save).toHaveBeenCalledWith('tabs', ContentWidthEnum.Small);
  rerender(fields(null));
  expect(target).toBeEmptyDOMElement();
  rerender(fields('grid'));
  expect(within(target).getByText('Lesson')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  click('M');
  expect(save).toHaveBeenCalledWith('grid', ContentWidthEnum.Medium);
  expect(save).toHaveBeenCalledTimes(2);
  rerender(fields('tabs', ContentWidthEnum.Small));
  expect(within(target).getByText('S')).toHaveAttribute('aria-pressed', 'true');
  click('Lesson');
  expect(save).toHaveBeenLastCalledWith('tabs', undefined);
  rerender(fields('tabs'));
  expect(within(target).getByText('Lesson')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  rerender(fields('grid'));
  expect(within(target).getByText('Lesson')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  rerender(fields('unknown'));
  expect(target).toBeEmptyDOMElement();
  unmount();
  target.remove();
});

it('keeps a standalone dialog and clears the override only on Apply', () => {
  const onSave = jest.fn();
  const onClose = jest.fn();
  render(
    <BlockAppearanceForm
      open
      currentContentWidth={ContentWidthEnum.Small}
      onSave={onSave}
      onClose={onClose}
    />,
  );
  expect(screen.getByRole('dialog')).toBeVisible();
  click('Lesson');
  expect(onSave).not.toHaveBeenCalled();
  click('Apply');
  expect(onSave).toHaveBeenCalledWith(undefined);
  expect(onClose).toHaveBeenCalledTimes(1);
});
