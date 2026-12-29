import {
  ComponentProps,
  ReactNode,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import { NotificationsProvider } from '@toolpad/core';
import { useFieldArray, UseFormReturn } from 'react-hook-form';
import * as yup from 'yup';

import { lightTheme } from '../styles/muiTheme';
import { FormControlIntegerField } from './FormControlIntegerField';
import { FormControlTextField } from './FormControlTextField';
import { FormControlUIProvider } from './FormControlUIContext';
import { FormCrudType } from '../redux/utils/types';
import { MiniForm } from './MiniForm';
import {
  FieldCaptureContext,
  FieldEditContext,
  cancelPendingAutoSaves,
  captureFields,
  flushPendingAutoSaves,
  flushPendingFields,
  getFieldDrafts,
  getOpenFieldNames,
  hasUnsavedFieldDrafts,
  leaveOutClosedFields,
  useFieldAttachment,
  useHasFieldDrafts,
} from './autoSave';

const dataCache = { title: 'Old title', passingScore: 80 };
const validationSchema = yup.object().shape({
  passingScore: yup
    .number()
    .required('Score required')
    .integer('Whole numbers only')
    .min(0, 'Below minimum')
    .max(100, 'Above maximum'),
});

/** Stands in for the root editor of a slide. */
let editor: object;
/** Says whether the slide holds what a block saved. */
let holds: jest.Mock<string | undefined, [unknown]>;

/** A block of the slide that gives the forms inside it a field. */
function Block({ name, children }: { name: string; children: ReactNode }) {
  const field = useFieldAttachment(editor, name, holds, () => name);
  return (
    <FieldCaptureContext.Provider value={field}>
      {children}
    </FieldCaptureContext.Provider>
  );
}

const capture = () => captureFields(editor);

const renderForm = (
  doAction: jest.Mock,
  shouldAutoSave = true,
  data: { title: string; passingScore?: number | string } = dataCache,
  failToasterMessage?: string,
  block?: string,
) => {
  const form = formOf(doAction, shouldAutoSave, data, failToasterMessage);
  return render(
    <ThemeProvider theme={lightTheme}>
      {block ? <Block name={block}>{form}</Block> : form}
      <button>Outside</button>
    </ThemeProvider>,
    { wrapper: NotificationsProvider },
  );
};

const formOf = (
  doAction: jest.Mock,
  shouldAutoSave = true,
  data: { title: string; passingScore?: number | string } = dataCache,
  failToasterMessage?: string,
) => (
  <FormControlUIProvider>
    <MiniForm
      dataCache={data}
      doAction={doAction}
      failToasterMessage={failToasterMessage}
      getFormFields={(formMethods, { errors }) => (
        <>
          <output>{formMethods.formState.isDirty ? 'Unsaved' : 'Saved'}</output>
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
    editor = {};
    holds = jest.fn<string | undefined, [unknown]>(() => undefined);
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
  });

  it('reports a synchronous failure to the capture that started it', async () => {
    doAction.mockImplementation(() => {
      throw new Error('Save failed');
    });
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'New title');

    await act(async () => {
      await expect(capture()).rejects.toMatchObject({
        key: 'quiz',
        message: 'Save failed',
      });
    });
    expect(screen.getByText('Save failed')).toBeTruthy();
    expect(screen.getByText('Unsaved')).toBeTruthy();
    expect(getFieldDrafts(editor)).toEqual([
      {
        key: 'quiz',
        values: { ...dataCache, title: 'New title' },
        error: 'Save failed',
      },
    ]);
  });

  it('writes each edit once and only for the editor being saved', async () => {
    const titles: string[] = [];
    doAction.mockImplementation(({ title }) => {
      titles.push(title);
    });
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'First');
    act(() => flushPendingFields({}));
    expect(titles).toEqual([]);
    act(() => {
      flushPendingFields(editor);
      flushPendingFields(editor);
      expect(titles).toEqual(['First']);
    });
    await change('title', 'Second');
    act(() => flushPendingFields(editor));
    await advance(1000);
    expect(titles).toEqual(['First', 'Second']);
    expect(getFieldDrafts(editor)).toEqual([]);
  });

  it('confirms a written edit before the form renders again', async () => {
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'First');
    expect(getFieldDrafts(editor)).toHaveLength(1);
    act(() => {
      flushPendingFields(editor);
      expect(getFieldDrafts(editor)).toEqual([]);
    });
  });

  it('keeps a failed edit and its reason until a new edit succeeds', async () => {
    doAction.mockRejectedValueOnce(new Error('Cannot save'));
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'First');
    await act(async () => flushPendingFields(editor));
    expect(screen.getByText('Cannot save')).toBeTruthy();
    expect(getFieldDrafts(editor)).toEqual([
      {
        key: 'quiz',
        values: { ...dataCache, title: 'First' },
        error: 'Cannot save',
      },
    ]);
    // The block accepts the values, so no check can name the field.
    expect(getOpenFieldNames(editor)).toEqual([undefined]);
    holds.mockReturnValue('Not in the slide');
    expect(getOpenFieldNames(editor)).toEqual(['quiz']);
    holds.mockReturnValue(undefined);
    await change('title', 'Second');
    await act(async () => flushPendingFields(editor));
    expect(screen.queryByText('Cannot save')).toBeNull();
    expect(getFieldDrafts(editor)).toEqual([]);
    expect(getOpenFieldNames(editor)).toEqual([]);
  });

  it('reports a synchronous failure to the flush of the old export', async () => {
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
  });

  it.each([true, false])(
    'rejects a capture waiting on blur and only shows the failure while mounted (unmount: %s)',
    async (unmount) => {
      const error = new Error('Save failed');
      doAction.mockImplementation(
        () =>
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(error), 100),
          ),
      );
      const { rerender } = renderForm(
        doAction,
        true,
        dataCache,
        'Cannot save',
        'quiz',
      );
      await settle();
      await change('title', 'New title');
      act(() => screen.getByText('Outside').focus());
      const result = expect(capture()).rejects.toThrow('Save failed');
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
      expect(doAction).toHaveBeenCalledTimes(1);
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

  it('captures a change before blur at once and waits for the save callback', async () => {
    let finish!: () => void;
    doAction.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const flushed = jest.fn();
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    const drafts = renderHook(() => useHasFieldDrafts(editor));
    expect(drafts.result.current).toBe(false);
    await change('title', 'New title');
    expect(drafts.result.current).toBe(true);
    expect(getFieldDrafts(editor)).toEqual([
      { key: 'quiz', values: { ...dataCache, title: 'New title' } },
    ]);

    let pending!: Promise<void>;
    act(() => {
      pending = capture().then(flushed);
    });
    expect(doAction).toHaveBeenCalledWith({
      title: 'New title',
      passingScore: 80,
    });
    await advance(1000);
    expect(flushed).not.toHaveBeenCalled();
    expect(holds).not.toHaveBeenCalled();
    expect(drafts.result.current).toBe(true);
    finish();
    await act(() => pending);
    expect(flushed).toHaveBeenCalledTimes(1);
    expect(holds).toHaveBeenCalledTimes(1);
    expect(doAction).toHaveBeenCalledTimes(1);
    expect(getFieldDrafts(editor)).toEqual([]);
    expect(drafts.result.current).toBe(false);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('counts an unsaved edit only while its form is open', async () => {
    const drafts = renderHook(() => useHasFieldDrafts(editor));
    const first = renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'New title');
    expect(drafts.result.current).toBe(true);
    first.unmount();
    expect(drafts.result.current).toBe(false);

    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    expect(drafts.result.current).toBe(false);
    await change('title', 'Next title');
    expect(drafts.result.current).toBe(true);
  });

  it('captures every autosaved form of the slide without focus and nothing else', async () => {
    const other = jest.fn();
    const manual = jest.fn();
    const dialog = jest.fn();
    const otherSlide = jest.fn();
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    renderForm(other, true, dataCache, undefined, 'download');
    renderForm(manual, false, dataCache, undefined, 'scenario');
    // The Save dialog's form belongs to no block.
    renderForm(dialog);
    const slide = editor;
    editor = {};
    renderForm(otherSlide, true, dataCache, undefined, 'quiz');
    editor = slide;
    await settle();
    screen.getAllByTestId('field-title').forEach((input, index) => {
      fireEvent.change(input, { target: { value: String(index) } });
    });
    await settle();

    await act(capture);
    expect(doAction).toHaveBeenCalledWith(
      expect.objectContaining({ title: '0' }),
    );
    expect(other).toHaveBeenCalledWith(expect.objectContaining({ title: '1' }));
    expect(manual).not.toHaveBeenCalled();
    expect(dialog).not.toHaveBeenCalled();
    expect(otherSlide).not.toHaveBeenCalled();
    await advance(1000);
    expect(doAction).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    expect(manual).not.toHaveBeenCalled();
    expect(dialog).toHaveBeenCalledTimes(1);
  });

  it('waits for a save already started by blur', async () => {
    doAction.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 100)),
    );
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'New title');
    act(() => screen.getByText('Outside').focus());

    const flushed = jest.fn();
    const pending = capture().then(flushed);
    await advance(99);
    expect(flushed).not.toHaveBeenCalled();
    await advance(1);
    await act(() => pending);
    expect(flushed).toHaveBeenCalledTimes(1);
    expect(doAction).toHaveBeenCalledTimes(1);
  });

  it('still flushes every pending autosave for callers of the old export', async () => {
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

  it('drops pending edits on unmount', async () => {
    const { unmount } = renderForm(doAction);
    await settle();
    await change('title', 'New title');
    expect(doAction).not.toHaveBeenCalled();

    unmount();
    expect(doAction).not.toHaveBeenCalled();
    await act(flushPendingAutoSaves);
    expect(doAction).not.toHaveBeenCalled();
    await advance(1000);
    expect(doAction).not.toHaveBeenCalled();
  });

  it('keeps the draft of an unmounted form for the slide', async () => {
    const { unmount } = renderForm(
      doAction,
      true,
      dataCache,
      undefined,
      'quiz',
    );
    await settle();
    await change('title', 'New title');

    unmount();
    await act(async () => {
      await expect(capture()).rejects.toMatchObject({
        key: 'quiz',
        message: 'The field closed before its change was saved.',
      });
    });
    await advance(1000);
    expect(doAction).not.toHaveBeenCalled();
    expect(getFieldDrafts(editor)).toEqual([
      {
        key: 'quiz',
        values: { ...dataCache, title: 'New title' },
        error: 'The field closed before its change was saved.',
      },
    ]);
  });

  it('keeps a new form of the same block from discarding the old draft', async () => {
    const { unmount } = renderForm(
      doAction,
      true,
      dataCache,
      undefined,
      'quiz',
    );
    await settle();
    await change('title', 'New title');
    unmount();

    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    expect(getFieldDrafts(editor)).toEqual([
      { key: 'quiz', values: { ...dataCache, title: 'New title' } },
    ]);
    await act(async () => {
      await expect(capture()).rejects.toThrow('The field closed');
    });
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

  it('captures the final invalid score after rapid typing', async () => {
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('passingScore', '1');
    await change('passingScore', '10');
    await change('passingScore', '101');
    expect(doAction).not.toHaveBeenCalled();

    await act(capture);
    expect(doAction).toHaveBeenCalledWith({ ...dataCache, passingScore: 101 });
    expect(screen.getByText('Above maximum')).toBeTruthy();
    await advance(500);
    expect(doAction).toHaveBeenCalledTimes(1);
  });

  describe.each([100, 250])('a value typed back after %i ms', (delay) => {
    const onEdit = jest.fn();
    const quiz = (action: jest.Mock) =>
      render(
        <ThemeProvider theme={lightTheme}>
          <FieldEditContext.Provider value={onEdit}>
            <Block name="quiz">{formOf(action)}</Block>
          </FieldEditContext.Provider>
        </ThemeProvider>,
        { wrapper: NotificationsProvider },
      );

    beforeEach(() => {
      onEdit.mockClear();
      holds.mockImplementation((values) =>
        JSON.stringify(values) === JSON.stringify(dataCache)
          ? undefined
          : 'The slide has another value.',
      );
    });

    it.each([
      ['passingScore', '800', '80'],
      ['title', 'Old titles', 'Old title'],
    ])('is no open change, but an edit of %s', async (name, other, value) => {
      quiz(doAction);
      await settle();
      expect(onEdit).not.toHaveBeenCalled();
      await change(name, other);
      await advance(delay);
      expect(getOpenFieldNames(editor)).toEqual(['quiz']);
      await change(name, value);

      expect(getOpenFieldNames(editor)).toEqual([]);
      expect(onEdit).toHaveBeenCalledTimes(1);
      await advance(2000);
      expect(getOpenFieldNames(editor)).toEqual([]);
      expect(doAction).not.toHaveBeenCalled();
    });

    it('is not what new data from the block is', async () => {
      const block = (data: typeof dataCache) => (
        <ThemeProvider theme={lightTheme}>
          <FieldEditContext.Provider value={onEdit}>
            <Block name="quiz">{formOf(doAction, true, data)}</Block>
          </FieldEditContext.Provider>
        </ThemeProvider>
      );
      const view = render(block(dataCache), { wrapper: NotificationsProvider });
      await settle();
      await advance(delay);
      view.rerender(block({ title: 'Undone title', passingScore: 70 }));
      await advance(2000);
      expect(screen.getByRole('textbox', { name: 'Title' })).toHaveProperty(
        'value',
        'Undone title',
      );
      expect(onEdit).not.toHaveBeenCalled();
      expect(doAction).not.toHaveBeenCalled();
    });

    it('is not needed for an edit that the block receives', async () => {
      quiz(doAction);
      await settle();
      await change('title', 'New title');
      await advance(500 + delay);
      expect(doAction).toHaveBeenCalledTimes(1);
      expect(onEdit).not.toHaveBeenCalled();
    });
  });

  it('publishes a raw invalid score before validation and captures it', async () => {
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    const input = screen.getByTestId('field-passingScore');
    act(() => input.focus());
    fireEvent.change(input, { target: { value: '101' } });
    // The resolver has not run yet.
    expect(screen.queryByText('Above maximum')).toBeNull();
    expect(getFieldDrafts(editor)).toEqual([
      { key: 'quiz', values: { ...dataCache, passingScore: 101 } },
    ]);

    await act(capture);
    expect(doAction).toHaveBeenCalledWith({ ...dataCache, passingScore: 101 });
    expect(screen.getByText('Above maximum')).toBeTruthy();
    expect(getFieldDrafts(editor)).toEqual([]);
  });

  it('rejects a capture with the reason of a failed timer save and retries it', async () => {
    doAction
      .mockRejectedValueOnce(new Error('Disk full'))
      .mockRejectedValueOnce(new Error('Disk full'))
      .mockResolvedValue(undefined);
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'New title');
    await advance(500);
    expect(screen.getByText('Disk full')).toBeTruthy();

    await act(async () => {
      await expect(capture()).rejects.toMatchObject({
        key: 'quiz',
        message: 'Disk full',
      });
    });
    expect(doAction).toHaveBeenCalledTimes(2);
    expect(getFieldDrafts(editor)).toHaveLength(1);
    expect(screen.getByText('Unsaved')).toBeTruthy();

    await act(capture);
    expect(doAction).toHaveBeenCalledTimes(3);
    expect(doAction).toHaveBeenLastCalledWith({
      ...dataCache,
      title: 'New title',
    });
    expect(getFieldDrafts(editor)).toEqual([]);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('rejects a capture when the block does not hold the saved values', async () => {
    holds.mockReturnValue('The block was removed before its change was saved.');
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'New title');

    await act(async () => {
      await expect(capture()).rejects.toThrow('The block was removed');
    });
    expect(doAction).toHaveBeenCalledTimes(1);
    expect(getFieldDrafts(editor)).toHaveLength(1);
  });

  it('keeps the draft of a closed form that a save left out', async () => {
    holds.mockReturnValue('The block does not hold this.');
    const { unmount } = renderForm(
      doAction,
      true,
      dataCache,
      undefined,
      'quiz',
    );
    await settle();
    await change('title', 'New title');
    leaveOutClosedFields(editor);
    expect(hasUnsavedFieldDrafts(editor)).toBe(true);

    unmount();
    expect(hasUnsavedFieldDrafts(editor)).toBe(true);
    leaveOutClosedFields(editor);
    expect(hasUnsavedFieldDrafts(editor)).toBe(false);
    expect(getFieldDrafts(editor)).toEqual([
      expect.objectContaining({ values: { ...dataCache, title: 'New title' } }),
    ]);

    // A new change of the same field counts again.
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'Newer title');
    expect(hasUnsavedFieldDrafts(editor)).toBe(true);
  });

  it.each([
    ['success', (resolve: () => void) => resolve()],
    [
      'failure',
      (_: () => void, reject: (error: Error) => void) =>
        reject(new Error('Disk full')),
    ],
  ])('gives up after two seconds and ignores a later %s', async (_, end) => {
    doAction.mockImplementation(
      () =>
        new Promise<void>((resolve, reject) =>
          setTimeout(() => end(resolve, reject), 3000),
        ),
    );
    renderForm(doAction, true, dataCache, 'Cannot save', 'quiz');
    await settle();
    await change('title', 'New title');

    const captured = jest.fn();
    const failed = jest.fn();
    capture().then(captured, failed);
    await advance(1999);
    expect(failed).not.toHaveBeenCalled();
    await advance(1);
    expect(failed).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'quiz',
        message: 'The change is still being saved.',
      }),
    );

    await advance(1000);
    expect(captured).not.toHaveBeenCalled();
    expect(holds).not.toHaveBeenCalled();
    expect(getFieldDrafts(editor)).toEqual([
      { key: 'quiz', values: { ...dataCache, title: 'New title' } },
    ]);
    // The form looks as it did when the capture gave up.
    expect(screen.getByText('Unsaved')).toBeTruthy();
    expect(screen.queryByText('Disk full')).toBeNull();
    expect(screen.queryByText('Cannot save')).toBeNull();

    // Retry saves again and confirms that the slide holds the values.
    doAction.mockReturnValue(undefined);
    await act(capture);
    expect(doAction).toHaveBeenCalledTimes(2);
    expect(holds).toHaveBeenCalledTimes(1);
    expect(getFieldDrafts(editor)).toEqual([]);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('rejects a capture when the form closes while it saves', async () => {
    doAction.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 100)),
    );
    const { rerender } = renderForm(
      doAction,
      true,
      dataCache,
      undefined,
      'quiz',
    );
    await settle();
    await change('title', 'New title');

    const result = expect(capture()).rejects.toMatchObject({
      key: 'quiz',
      message: 'The field closed before its change was saved.',
    });
    // The block stays while its form closes.
    rerender(
      <ThemeProvider theme={lightTheme}>
        <Block name="quiz">
          <div />
        </Block>
        <button>Outside</button>
      </ThemeProvider>,
    );
    await advance(100);
    await result;
    expect(holds).not.toHaveBeenCalled();
    expect(getFieldDrafts(editor)).toEqual([
      expect.objectContaining({
        key: 'quiz',
        values: { ...dataCache, title: 'New title' },
      }),
    ]);
  });

  it('rejects a capture when the block goes away while the form saves', async () => {
    doAction.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 100)),
    );
    const { unmount } = renderForm(
      doAction,
      true,
      dataCache,
      undefined,
      'quiz',
    );
    await settle();
    await change('title', 'New title');

    const result = expect(capture()).rejects.toThrow(
      'The block was removed before its change was saved.',
    );
    unmount();
    await advance(100);
    await result;
    expect(getFieldDrafts(editor)).toHaveLength(1);
  });

  it('releases a save once the block holds it, without a read', async () => {
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'New title');
    await advance(500);
    expect(holds).toHaveBeenCalledTimes(1);

    // A later change of the slide no longer concerns the saved draft.
    holds.mockReturnValue('The block does not hold the saved change.');
    expect(getFieldDrafts(editor)).toEqual([]);
    await act(capture);
    expect(doAction).toHaveBeenCalledTimes(1);
  });

  it('keeps a saved draft that the block does not hold, with the reason', async () => {
    holds.mockReturnValue('The block does not hold the saved change.');
    renderForm(doAction, true, dataCache, undefined, 'quiz');
    await settle();
    await change('title', 'New title');
    await advance(500);

    expect(getFieldDrafts(editor)).toEqual([
      {
        key: 'quiz',
        values: { ...dataCache, title: 'New title' },
        error: 'The block does not hold the saved change.',
      },
    ]);
  });

  it('does not attach a form opened from inside a block form', async () => {
    const inner = jest.fn();
    render(
      <ThemeProvider theme={lightTheme}>
        <Block name="quiz">
          <FormControlUIProvider>
            <MiniForm
              dataCache={{ title: 'Outer' }}
              doAction={doAction}
              getFormFields={() => (
                <FormControlUIProvider>
                  <MiniForm
                    dataCache={dataCache}
                    doAction={inner}
                    getFormFields={(formMethods) => (
                      <FormControlTextField
                        control={formMethods.control}
                        name="title"
                        label="Title"
                      />
                    )}
                    shouldAutoSave
                    shouldDisplaySave={false}
                    validationSchema={validationSchema}
                  />
                </FormControlUIProvider>
              )}
              shouldAutoSave
              shouldDisplaySave={false}
              validationSchema={yup.object()}
            />
          </FormControlUIProvider>
        </Block>
      </ThemeProvider>,
      { wrapper: NotificationsProvider },
    );
    await settle();
    await change('title', 'New title');

    expect(getFieldDrafts(editor)).toEqual([]);
    await act(capture);
    expect(inner).not.toHaveBeenCalled();
    await advance(500);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(doAction).not.toHaveBeenCalled();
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

/** Fields that the author fills by typing, by adding a row and through a link. */
function LessonFields({ formMethods }: { formMethods: UseFormReturn }) {
  const { control, formState, setValue, watch } = formMethods;
  const { append, fields } = useFieldArray({ control, name: 'rows' });
  const link = watch('link');
  // The dialogs that clone a project name it after its address in this way.
  useEffect(() => {
    if (link) setValue('name', link.split('/').pop());
  }, [link, setValue]);
  return (
    <>
      <output>{formState.isDirty ? 'Unsaved' : 'Saved'}</output>
      {['title', 'link', 'name'].map((name) => (
        <FormControlTextField
          key={name}
          control={control}
          name={name}
          label={name}
        />
      ))}
      <ul>
        {fields.map(({ id }) => (
          <li key={id} />
        ))}
      </ul>
      <button type="button" onClick={() => append({ text: '' })}>
        Add row
      </button>
    </>
  );
}

describe('MiniForm when its data refreshes', () => {
  const first = { title: 'First', link: '', name: '', rows: [] };
  const later = { title: 'Later', link: '', name: '', rows: [] };
  const lessonSchema = yup.object();

  /** Shows the form and returns a way to give it other props. */
  const show = async (
    props: Partial<ComponentProps<typeof MiniForm>> = {},
    block?: string,
  ) => {
    const element = (changed: Partial<ComponentProps<typeof MiniForm>>) => {
      const form = (
        <FormControlUIProvider>
          <MiniForm
            dataCache={first}
            getFormFields={(formMethods) => (
              <LessonFields formMethods={formMethods} />
            )}
            validationSchema={lessonSchema}
            {...props}
            {...changed}
          />
        </FormControlUIProvider>
      );
      return (
        <ThemeProvider theme={lightTheme}>
          {block ? <Block name={block}>{form}</Block> : form}
        </ThemeProvider>
      );
    };
    const { rerender } = render(element({}), {
      wrapper: NotificationsProvider,
    });
    await settle();
    return async (changed: Partial<ComponentProps<typeof MiniForm>>) => {
      rerender(element(changed));
      await settle();
    };
  };

  const input = (name: string) =>
    screen.getByTestId<HTMLInputElement>(`field-${name}`);

  /** Replaces the clock of React in the tests that need it. */
  let clock: jest.SpyInstance<number, []> | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    editor = {};
    holds = jest.fn<string | undefined, [unknown]>(() => undefined);
  });

  afterEach(() => {
    clock?.mockRestore();
    clock = undefined;
    jest.useRealTimers();
  });

  it('keeps typed text with its focus and caret, still unsaved', async () => {
    const update = await show();
    await change('title', 'Typed');
    input('title').setSelectionRange(2, 2);

    await update({ dataCache: later });

    expect(input('title').value).toBe('Typed');
    expect(document.activeElement).toBe(input('title'));
    expect(input('title').selectionStart).toBe(2);
    expect(screen.getByText('Unsaved')).toBeTruthy();
  });

  it('gives an untouched form the new data', async () => {
    const update = await show();

    await update({ dataCache: later });

    expect(input('title').value).toBe('Later');
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('takes the next data once the typed text is put back', async () => {
    const update = await show();
    await change('title', 'Typed');
    await change('title', 'First');

    await update({ dataCache: later });

    expect(input('title').value).toBe('Later');
  });

  it('takes the next data after Cancel', async () => {
    const update = await show();
    await change('title', 'Typed');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(input('title').value).toBe('First');

    await update({ dataCache: later });

    expect(input('title').value).toBe('Later');
  });

  it('keeps an added row', async () => {
    const update = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    await settle();

    await update({ dataCache: later });

    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('keeps a value that the form filled in from typed text', async () => {
    const update = await show();
    await change('link', 'group/atlas');
    expect(input('name').value).toBe('atlas');

    await update({ dataCache: { ...later, name: 'other' } });

    expect(input('name').value).toBe('atlas');
  });

  it('keeps typed text when the form becomes read only', async () => {
    const update = await show();
    await change('title', 'Typed');

    await update({ crudType: FormCrudType.view });

    expect(input('title').value).toBe('Typed');
  });

  it('still saves the typed text of a pending autosave', async () => {
    const doAction = jest.fn();
    const update = await show({ doAction, shouldAutoSave: true });
    await change('title', 'Typed');

    await update({ dataCache: later });
    await advance(500);

    expect(doAction.mock.calls).toEqual([[{ ...first, title: 'Typed' }]]);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('takes its saved data back and later data after an autosave', async () => {
    const doAction = jest.fn();
    const update = await show({ doAction, shouldAutoSave: true });
    await change('title', ' Typed ');
    await advance(500);
    expect(doAction).toHaveBeenCalledTimes(1);

    // The caller may tidy what it saved, as the scenario block does.
    await update({ dataCache: { ...first, title: 'Typed' } });
    expect(input('title').value).toBe('Typed');
    await update({ dataCache: later });
    expect(input('title').value).toBe('Later');

    await advance(500);
    expect(doAction).toHaveBeenCalledTimes(1);
  });

  describe('while an autosave runs', () => {
    const saved = { ...first, title: 'Tidied' };

    /** Types a title and starts a save that ends when the test says so. */
    const startSave = async () => {
      let end: (error?: Error) => void;
      const doAction = jest.fn(
        () =>
          new Promise<void>((resolve, reject) => {
            end = (error) => (error ? reject(error) : resolve());
          }),
      );
      const update = await show({ doAction, shouldAutoSave: true });
      const endSave = (error?: Error) => act(async () => end(error));
      await change('title', 'Typed');
      return { doAction, endSave, update };
    };

    it('takes data that arrives before the save ends', async () => {
      const { doAction, endSave, update } = await startSave();
      await advance(500);

      await update({ dataCache: saved });
      expect(input('title').value).toBe('Typed');
      await endSave();

      expect(input('title').value).toBe('Tidied');
      expect(screen.getByText('Saved')).toBeTruthy();
      await advance(500);
      expect(doAction).toHaveBeenCalledTimes(1);
    });

    it('takes data that arrives after the save ended', async () => {
      const { doAction, endSave, update } = await startSave();
      await advance(500);

      await endSave();
      expect(input('title').value).toBe('Typed');
      await update({ dataCache: saved });

      expect(input('title').value).toBe('Tidied');
      await advance(500);
      expect(doAction).toHaveBeenCalledTimes(1);
    });

    it('takes data that is rendered inside the save itself', async () => {
      const doAction = jest.fn();
      /** Renders its new content before the save returns, as a block does. */
      function Caller() {
        const [data, setData] = useState(first);
        return (
          <MiniForm
            dataCache={data}
            doAction={(values) => {
              doAction(values);
              flushSync(() => setData(saved));
            }}
            getFormFields={(formMethods) => (
              <LessonFields formMethods={formMethods} />
            )}
            shouldAutoSave
            validationSchema={lessonSchema}
          />
        );
      }
      render(
        <ThemeProvider theme={lightTheme}>
          <FormControlUIProvider>
            <Caller />
          </FormControlUIProvider>
        </ThemeProvider>,
        { wrapper: NotificationsProvider },
      );
      await settle();
      await change('title', 'Typed');
      await advance(500);

      expect(input('title').value).toBe('Tidied');
      await advance(500);
      expect(doAction.mock.calls).toEqual([[{ ...first, title: 'Typed' }]]);
    });

    it.each([
      // The save itself draws the form once before it hands its data over.
      ['drawn with the data of a save', 'drawn', 2],
      ['given the data of a save', 'given', 1],
    ])(
      'keeps a letter that is typed once the form was %s',
      async (_, step, count) => {
        // React lets a key in between two pieces of work, as in a browser,
        // only on its own timers and outside act, which waitFor turns off.
        jest.useRealTimers();
        // It does so once its time is used up, so the test sets the time.
        let time = performance.now();
        clock = jest.spyOn(performance, 'now').mockImplementation(() => time);
        const doAction = jest.fn();
        let steps = 0;

        /** Types the letter as soon as React has ended the chosen step. */
        const reach = (reached: string) => {
          // A second is far more than React works before it stops.
          time += 1_000;
          if (doAction.mock.calls.length !== 1 || reached !== step) return;
          steps += 1;
          if (steps !== count) return;
          queueMicrotask(() => {
            const setValue = Object.getOwnPropertyDescriptor(
              HTMLInputElement.prototype,
              'value',
            )?.set;
            setValue?.call(input('title'), 'Typed 2');
            input('title').dispatchEvent(new Event('input', { bubbles: true }));
          });
        };
        function SlowFields({ formMethods }: { formMethods: UseFormReturn }) {
          const { watch } = formMethods;
          useLayoutEffect(() => reach('drawn'));
          useEffect(() => {
            const { unsubscribe } = watch((_values, { name }) => {
              // Only a reset gives the form values without naming a field.
              if (!name) reach('given');
            });
            return unsubscribe;
          }, [watch]);
          return <LessonFields formMethods={formMethods} />;
        }
        function Caller() {
          const [data, setData] = useState(first);
          return (
            <MiniForm
              autoSaveDebounceTime={50}
              dataCache={data}
              doAction={(values) => {
                doAction({ ...values });
                setData({ ...values, link: 'saved' });
              }}
              getFormFields={(formMethods) => (
                <SlowFields formMethods={formMethods} />
              )}
              shouldAutoSave
              validationSchema={lessonSchema}
            />
          );
        }
        render(
          <ThemeProvider theme={lightTheme}>
            <FormControlUIProvider>
              <Caller />
            </FormControlUIProvider>
          </ThemeProvider>,
          { wrapper: NotificationsProvider },
        );
        await settle();
        await change('title', 'Typed');

        await waitFor(() => expect(steps).toBeGreaterThanOrEqual(count));
        await waitFor(() =>
          expect(doAction).toHaveBeenLastCalledWith(
            expect.objectContaining({ title: 'Typed 2' }),
          ),
        );
        expect(input('title').value).toBe('Typed 2');
      },
    );

    it('never takes data from before the save', async () => {
      const { endSave, update } = await startSave();
      await update({ dataCache: later });
      await advance(500);

      // A caller that renders during the save hands the same data over again.
      await update({ dataCache: { ...later } });
      await endSave();

      expect(input('title').value).toBe('Typed');
      expect(screen.getByText('Saved')).toBeTruthy();
    });

    it('keeps text that is typed before the save ends', async () => {
      const { endSave, update } = await startSave();
      await advance(500);

      await update({ dataCache: saved });
      await change('title', 'Typed again');
      await endSave();

      expect(input('title').value).toBe('Typed again');
      expect(screen.getByText('Unsaved')).toBeTruthy();
    });

    it('keeps text that is put back before the save ends', async () => {
      const { endSave, update } = await startSave();
      await advance(500);

      await update({ dataCache: saved });
      await change('title', 'First');
      await endSave();

      expect(input('title').value).toBe('First');
    });

    it('keeps the typed text when the save fails', async () => {
      const { endSave, update } = await startSave();
      await advance(500);

      await update({ dataCache: saved });
      await endSave(new Error('Save failed'));

      expect(input('title').value).toBe('Typed');
      expect(screen.getByText('Unsaved')).toBeTruthy();
    });
  });

  it('keeps the draft that a block published for its slide', async () => {
    const update = await show(
      { doAction: jest.fn(), shouldAutoSave: true },
      'quiz',
    );
    await change('title', 'Typed');

    await update({ dataCache: later });

    expect(getFieldDrafts(editor)).toEqual([
      { key: 'quiz', values: { ...first, title: 'Typed' } },
    ]);
  });
});
