import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import * as yup from 'yup';

import { lightTheme } from '../styles/muiTheme';
import { FormControlIntegerField } from './FormControlIntegerField';
import { FormControlTextField } from './FormControlTextField';
import { FormControlUIProvider } from './FormControlUIContext';
import { MiniForm } from './MiniForm';
import { cancelPendingAutoSaves, flushPendingAutoSaves } from './autoSave';

const dataCache = { title: 'Old title', passingScore: 80 };
const validationSchema = yup.object().shape({});

const renderForm = (doAction: jest.Mock, shouldAutoSave = true) =>
  render(
    <ThemeProvider theme={lightTheme}>
      <FormControlUIProvider>
        <MiniForm
          dataCache={dataCache}
          doAction={doAction}
          getFormFields={(formMethods) => (
            <>
              <FormControlTextField
                control={formMethods.control}
                name="title"
                label="Title"
              />
              <FormControlIntegerField
                {...formMethods}
                name="passingScore"
                label="Passing %"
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
    expect(doAction).toHaveBeenCalledWith(expect.objectContaining({ title: '0' }));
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

  it('saves the pending edit when the form unmounts', async () => {
    const { unmount } = renderForm(doAction);
    await settle();
    await change('title', 'New title');
    expect(doAction).not.toHaveBeenCalled();

    unmount();
    await advance(1000);

    expect(doAction).toHaveBeenCalledTimes(1);
    expect(doAction).toHaveBeenCalledWith({
      title: 'New title',
      passingScore: 80,
    });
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
});
