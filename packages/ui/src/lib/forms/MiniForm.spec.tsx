import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import { NotificationsProvider } from '@toolpad/core';
import * as yup from 'yup';

import { lightTheme } from '../styles/muiTheme';
import { FormControlIntegerField } from './FormControlIntegerField';
import { FormControlTextField } from './FormControlTextField';
import { FormControlUIProvider } from './FormControlUIContext';
import { MiniForm } from './MiniForm';
import { cancelPendingAutoSaves, flushPendingAutoSaves } from './autoSave';

const dataCache = { title: 'Old title', passingScore: 80 };
const validationSchema = yup.object().shape({
  passingScore: yup
    .number()
    .required('Score required')
    .integer('Whole numbers only')
    .min(0, 'Below minimum')
    .max(100, 'Above maximum'),
});

const renderForm = (
  doAction: jest.Mock,
  shouldAutoSave = true,
  data: { title: string; passingScore?: number | string } = dataCache,
  failToasterMessage?: string,
) =>
  render(
    <ThemeProvider theme={lightTheme}>
      <FormControlUIProvider>
        <MiniForm
          dataCache={data}
          doAction={doAction}
          failToasterMessage={failToasterMessage}
          getFormFields={(formMethods, { errors }) => (
            <>
              <output>
                {formMethods.formState.isDirty ? 'Unsaved' : 'Saved'}
              </output>
              <FormControlTextField
                control={formMethods.control}
                name="title"
                label="Title"
              />
              <FormControlIntegerField
                {...formMethods}
                name="passingScore"
                label="Passing %"
                required
                error={Boolean(errors.passingScore)}
                helperText={errors.passingScore?.message}
              />
            </>
          )}
          shouldAutoSave={shouldAutoSave}
          shouldDisplaySave={false}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
      <button>Outside</button>
    </ThemeProvider>,
    { wrapper: NotificationsProvider },
  );

/** Let the resolver promises settle without moving the fake clock. */
const settle = () => act(async () => undefined);

const advance = (milliseconds: number) =>
  act(async () => {
    jest.advanceTimersByTime(milliseconds);
  });

const change = async (fieldName: string, value: string) => {
  const input = screen.getByTestId(`field-${fieldName}`);
  act(() => input.focus());
  fireEvent.change(input, { target: { value } });
  await settle();
};

describe('MiniForm autosave', () => {
  let doAction: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    doAction = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps a rejected timer save dirty until a later edit succeeds', async () => {
    let stored = dataCache;
    doAction
      .mockRejectedValueOnce(new Error('Save failed'))
      .mockImplementation((data) => {
        stored = data;
      });
    renderForm(doAction);
    await settle();
    await change('title', 'New title');
    await advance(500);

    expect(screen.getByText('Save failed')).toBeTruthy();
    expect(screen.getByText('Unsaved')).toBeTruthy();
    await act(flushPendingAutoSaves);
    await advance(500);
    expect(stored).toEqual(dataCache);

    await change('passingScore', '90');
    await advance(500);
    expect(stored).toEqual({ title: 'New title', passingScore: 90 });
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(screen.queryByText('Save failed')).toBeNull();
  });

  it('shows a synchronous blur failure in the form and toaster', async () => {
    doAction.mockImplementation(() => {
      throw new Error('Cannot save');
    });
    renderForm(doAction, true, dataCache, 'Save failed');
    await settle();
    await change('title', 'New title');
    act(() => screen.getByText('Outside').focus());
    await settle();

    expect(screen.getAllByText('Cannot save')).toHaveLength(2);
    expect(screen.getByText('Unsaved')).toBeTruthy();
    await act(flushPendingAutoSaves);
  });

  it('reports a synchronous failure to the flush that started it', async () => {
    const error = new Error('Save failed');
    doAction.mockImplementation(() => {
      throw error;
    });
    renderForm(doAction);
    await settle();
    await change('title', 'New title');

    await act(async () => {
      await expect(flushPendingAutoSaves()).rejects.toBe(error);
    });
    expect(screen.getByText('Save failed')).toBeTruthy();
    expect(screen.getByText('Unsaved')).toBeTruthy();
    await act(flushPendingAutoSaves);
  });

  it.each([true, false])(
    'rejects a flush waiting on blur and only shows the failure while mounted (unmount: %s)',
    async (unmount) => {
      const error = new Error('Save failed');
      doAction.mockImplementation(
        () =>
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(error), 100),
          ),
      );
      const { rerender } = renderForm(doAction, true, dataCache, 'Cannot save');
      await settle();
      await change('title', 'New title');
      act(() => screen.getByText('Outside').focus());
      const result = expect(flushPendingAutoSaves()).rejects.toBe(error);
      // Keep the notification provider mounted so a late toast would be visible.
      if (unmount) rerender(<div />);
      await advance(100);
      await result;

      if (unmount) {
        expect(screen.queryByText('Save failed')).toBeNull();
      } else {
        expect(screen.getAllByText('Save failed')).toHaveLength(2);
        expect(screen.getByText('Unsaved')).toBeTruthy();
      }
      await act(flushPendingAutoSaves);
    },
  );

  it('marks only a completed save clean and preserves a newer edit', async () => {
    doAction.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 100)),
    );
    renderForm(doAction);
    await settle();
    await change('title', 'First');
    await advance(500);
    expect(screen.getByText('Unsaved')).toBeTruthy();
    await change('title', 'Second');
    await advance(100);
    expect(screen.getByText('Unsaved')).toBeTruthy();
    await advance(500);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('flushes immediately and waits for the save callback', async () => {
    let finish!: () => void;
    doAction.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const flushed = jest.fn();
    renderForm(doAction);
    await settle();
    await change('title', 'New title');

    let pending!: Promise<void>;
    act(() => {
      pending = flushPendingAutoSaves().then(flushed);
    });
    expect(doAction).toHaveBeenCalledWith({
      title: 'New title',
      passingScore: 80,
    });
    await advance(1000);
    expect(flushed).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(flushed).toHaveBeenCalledTimes(1);
    expect(doAction).toHaveBeenCalledTimes(1);
  });

  it('flushes every pending autosave without focus and skips manual forms', async () => {
    const other = jest.fn();
    const manual = jest.fn();
    renderForm(doAction);
    renderForm(other);
    renderForm(manual, false);
    await settle();
    screen.getAllByTestId('field-title').forEach((input, index) => {
      fireEvent.change(input, { target: { value: String(index) } });
    });
    await settle();

    await act(flushPendingAutoSaves);
    expect(doAction).toHaveBeenCalledWith(
      expect.objectContaining({ title: '0' }),
    );
    expect(other).toHaveBeenCalledWith(expect.objectContaining({ title: '1' }));
    await advance(1000);
    expect(doAction).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    expect(manual).not.toHaveBeenCalled();
  });

  it('waits for a save already started by blur', async () => {
    doAction.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 100)),
    );
    renderForm(doAction);
    await settle();
    await change('title', 'New title');
    act(() => screen.getByText('Outside').focus());

    const flushed = jest.fn();
    const pending = flushPendingAutoSaves().then(flushed);
    await advance(99);
    expect(flushed).not.toHaveBeenCalled();
    await advance(1);
    await pending;
    expect(doAction).toHaveBeenCalledTimes(1);
  });

  it('does not replay a cancelled edit on flush, blur or unmount', async () => {
    const { unmount } = renderForm(doAction);
    await settle();
    await change('title', 'Discard this');

    cancelPendingAutoSaves();
    await act(flushPendingAutoSaves);
    act(() => screen.getByText('Outside').focus());
    unmount();
    expect(doAction).not.toHaveBeenCalled();
    await advance(1000);
    expect(doAction).not.toHaveBeenCalled();
  });

  it('drops pending edits on unmount even without an explicit cancel', async () => {
    const { unmount } = renderForm(doAction);
    await settle();
    await change('title', 'New title');
    expect(doAction).not.toHaveBeenCalled();

    unmount();
    expect(doAction).not.toHaveBeenCalled();
    await act(flushPendingAutoSaves);
    await advance(1000);
    expect(doAction).not.toHaveBeenCalled();
  });

  it('saves the pending edit once when focus leaves the form', async () => {
    renderForm(doAction);
    await settle();
    await change('title', 'New title');
    expect(doAction).not.toHaveBeenCalled();

    act(() => screen.getByText('Outside').focus());

    expect(doAction).toHaveBeenCalledTimes(1);
    expect(doAction).toHaveBeenCalledWith({
      title: 'New title',
      passingScore: 80,
    });

    await advance(1000);
    expect(doAction).toHaveBeenCalledTimes(1);
  });

  it('keeps the debounce when focus moves inside the form', async () => {
    renderForm(doAction);
    await settle();
    await change('title', 'New title');

    act(() => screen.getByTestId('field-passingScore').focus());
    expect(doAction).not.toHaveBeenCalled();

    await advance(500);
    expect(doAction).toHaveBeenCalledTimes(1);
  });

  it('does not save again on blur or unmount after the timer fired', async () => {
    const { unmount } = renderForm(doAction);
    await settle();
    await change('title', 'New title');
    await advance(500);
    expect(doAction).toHaveBeenCalledTimes(1);

    act(() => screen.getByText('Outside').focus());
    unmount();

    expect(doAction).toHaveBeenCalledTimes(1);
  });

  it('saves a change to only an integer field', async () => {
    renderForm(doAction);
    await settle();
    await change('passingScore', '65');
    await advance(500);

    expect(doAction).toHaveBeenCalledTimes(1);
    expect(doAction).toHaveBeenCalledWith({
      title: 'Old title',
      passingScore: 65,
    });
  });

  it.each([101, -5, 66.5, '80', undefined])(
    'passes the title edit and the original score %p to the caller',
    async (passingScore) => {
      const score = passingScore === undefined ? {} : { passingScore };
      renderForm(doAction, true, { title: 'Old title', ...score });
      await settle();
      await change('title', 'New title');
      await advance(500);

      expect(doAction).toHaveBeenCalledTimes(1);
      expect(doAction).toHaveBeenCalledWith({ title: 'New title', ...score });
    },
  );

  it('passes each raw score when typing pauses after each digit', async () => {
    renderForm(doAction);
    await settle();
    for (const value of ['1', '10', '101']) {
      await change('passingScore', value);
      await advance(500);
    }
    expect(doAction.mock.calls.map(([data]) => data.passingScore)).toEqual([
      1, 10, 101,
    ]);
    expect(screen.getByText('Above maximum')).toBeTruthy();
  });

  it('flushes the final invalid score after rapid typing', async () => {
    renderForm(doAction);
    await settle();
    await change('passingScore', '1');
    await change('passingScore', '10');
    await change('passingScore', '101');
    expect(doAction).not.toHaveBeenCalled();

    await act(flushPendingAutoSaves);
    expect(doAction).toHaveBeenCalledWith({ ...dataCache, passingScore: 101 });
    expect(screen.getByText('Above maximum')).toBeTruthy();
    await advance(500);
    expect(doAction).toHaveBeenCalledTimes(1);
  });

  it('passes a cleared score on blur after two backspaces', async () => {
    renderForm(doAction);
    await settle();
    await change('passingScore', '8');
    await change('passingScore', '');
    act(() => screen.getByText('Outside').focus());
    expect(doAction).toHaveBeenCalledWith({
      ...dataCache,
      passingScore: undefined,
    });
    expect(screen.getByText('Score required')).toBeTruthy();
  });
});
