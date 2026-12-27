import { ReactElement } from 'react';
import { FieldValues, useForm, UseFormReturn } from 'react-hook-form';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from '@mui/material';
import { CTFContentSchema, CTFState } from '@rapid-cmi5/cmi5-build-common';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotificationsProvider } from '@toolpad/core';
import * as yup from 'yup';
import { AuCTF } from './cmi5/ctf/CTF';
import { ctfReducer } from './cmi5/ctf/ctfReducer';
import CollapsibleThing from './cmi5/markdown/CollapsibleThing';
import { ListView } from './data-display/ListView';
import { DynamicSelectorFieldGroup } from './forms/DynamicSelectorFieldGroup';
import { FileFormFieldArray } from './forms/FileFormFieldArray';
import { Form } from './forms/Form';
import { FormControlUIProvider } from './forms/FormControlUIContext';
import { FormFieldArray } from './forms/FormFieldArray';
import { MiniForm } from './forms/MiniForm';
import { MultiSelectButton } from './forms/MultiSelectButton';
import { SharedFormWithProvider } from './forms/SharedFormWithProvider';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
  ButtonModalMinorUi,
} from './inputs/buttons/buttonsmodal';
import { FileUpload } from './inputs/file-upload/FileUpload';
import {
  ComboBoxSelectorUi,
  SelectorMainUi,
} from './inputs/selectors/selectors';
import { TextFieldMainUi } from './inputs/textfields/textfields';
import { ModalDialog } from './modals/ModalDialog';
import { BookmarksContext } from './navigation/bookmark/BookmarksContext';
import { StepperContext } from './navigation/stepper/StepperContext';
import { commonAppReducer } from './redux/commonAppReducer';
import { FormCrudType } from './redux/utils/types';
import { lightTheme } from './styles/muiTheme';
import {
  ButtonAlertUi,
  ButtonChipUi,
  ButtonInfoField,
  ButtonLoadingUi,
  ButtonMainUi,
  ButtonMinorUi,
  ButtonOptions,
  ButtonSelectUi,
} from './utility/buttons';

jest.mock('./cmi5/ctf/FlagEffect', () => ({ FlagEffect: () => null }));

// The test environment has no layout, so nothing is measured or comes into view.
class NoObserver {
  observe = jest.fn();
  unobserve = jest.fn();
  disconnect = jest.fn();
}
Object.assign(globalThis, {
  IntersectionObserver: NoObserver,
  ResizeObserver: NoObserver,
});

const bookmarks = new Proxy(
  {},
  { get: () => () => undefined },
) as React.ContextType<typeof BookmarksContext>;

const createStore = () =>
  configureStore({
    reducer: combineReducers({
      commonApp: commonAppReducer,
      auCTF: ctfReducer,
    }),
  });

/** Renders each element with its own state. */
function renderEach(...elements: ReactElement[]) {
  return render(copies(createStore, elements));
}

/**
 * Renders the elements with one state for all, like two activities on a slide.
 * Returns a function that shows other elements in their places.
 */
function renderTogether(...elements: ReactElement[]) {
  const store = createStore();
  const { rerender } = render(copies(() => store, elements));
  return (...next: ReactElement[]) => rerender(copies(() => store, next));
}

function copies(getStore: typeof createStore, elements: ReactElement[]) {
  return (
    <>
      {elements.map((element, index) => {
        const store = getStore();
        return (
          <section key={index} aria-label={`copy ${index + 1}`}>
            <Provider store={store}>
              <MemoryRouter>
                <NotificationsProvider>
                  <ThemeProvider theme={lightTheme}>
                    <BookmarksContext.Provider value={bookmarks}>
                      <FormControlUIProvider>{element}</FormControlUIProvider>
                    </BookmarksContext.Provider>
                  </ThemeProvider>
                </NotificationsProvider>
              </MemoryRouter>
            </Provider>
          </section>
        );
      })}
    </>
  );
}

const inCopy = (number: number) =>
  within(screen.getByRole('region', { name: `copy ${number}` }));

const repeatedIds = () => {
  const ids = Array.from(document.querySelectorAll('[id]'), ({ id }) => id);
  return ids.filter((id, index) => ids.indexOf(id) !== index);
};

function WithForm({
  children,
}: {
  children: (formMethods: UseFormReturn<FieldValues>) => ReactElement;
}) {
  return children(
    useForm<FieldValues>({
      defaultValues: { tags: ['a', 'b'], files: [{ name: 'plan.txt' }] },
    }),
  );
}

const ctf = CTFContentSchema.parse({
  cmi5QuizId: 'ctf',
  title: 'Flags',
  completionRequired: 'attempted',
  moveOnCriteria: 'completed-and-passed',
  passingScore: 100,
  questions: [
    {
      cmi5QuestionId: 'q',
      question: 'Which flag?',
      type: 'freeResponse',
      typeAttributes: { grading: 'exact', correctAnswer: 'f' },
    },
  ],
});

const formProps = {
  dataCache: { title: 'a' },
  doAction: jest.fn(),
  featureNameOverride: 'Topic',
  formTopic: 'topic',
  getFormFields: () => <i />,
  instructions: 'Fill in the form',
  onCancel: jest.fn(),
  onClose: jest.fn(),
  onResponse: jest.fn(),
  validationSchema: yup.object(),
};
const miniForm = (crudType: FormCrudType) => (
  <MiniForm {...formProps} crudType={crudType} />
);
const sharedForm = (crudType: FormCrudType) => (
  <SharedFormWithProvider {...formProps} crudType={crudType} />
);
const steppedForm = (crudType: FormCrudType) => (
  <StepperContext.Provider
    value={{
      activeStep: 0,
      isStepperEnabled: true,
      steps: ['One', 'Two'],
      setCurrentStep: jest.fn(),
      setStepErrors: jest.fn(),
    }}
  >
    <SharedFormWithProvider {...formProps} crudType={crudType} hasStepper />
  </StepperContext.Provider>
);

const list = (
  <WithForm>
    {(formMethods) => (
      <FormFieldArray
        allowReOrder
        allowSingleItemView
        arrayFieldName="tags"
        defaultValues=""
        errors={{}}
        formMethods={formMethods}
      />
    )}
  </WithForm>
);
const fileList = (
  <WithForm>
    {(formMethods) => (
      <FileFormFieldArray
        {...({
          ...formMethods,
          arrayFieldName: 'files',
          crudType: FormCrudType.edit,
          errors: {},
          formMethods,
        } as unknown as React.ComponentProps<typeof FileFormFieldArray>)}
      />
    )}
  </WithForm>
);
const record = (isFocused = false) => (
  <WithForm>
    {(formMethods) => (
      <DynamicSelectorFieldGroup
        crudType={FormCrudType.edit}
        formProps={{
          fieldName: 'record',
          formMethods,
          indexedArrayField: 'record',
          indexedErrors: undefined,
          isFocused,
          placeholder: '',
          readOnly: false,
        }}
        inspectorProps={{ shouldFetch: false, shouldResolve: false }}
        queryKey="record"
        topicId="record"
      />
    )}
  </WithForm>
);

const components: [string, ReactElement][] = [
  ['ButtonMainUi', <ButtonMainUi>Go</ButtonMainUi>],
  ['ButtonMinorUi', <ButtonMinorUi>Go</ButtonMinorUi>],
  ['ButtonMinorUi with tip', <ButtonMinorUi tooltip="Tip">Go</ButtonMinorUi>],
  ['ButtonAlertUi', <ButtonAlertUi>Go</ButtonAlertUi>],
  ['ButtonChipUi', <ButtonChipUi label="Go" />],
  ['ButtonLoadingUi', <ButtonLoadingUi>Go</ButtonLoadingUi>],
  ['ButtonSelectUi', <ButtonSelectUi>Go</ButtonSelectUi>],
  ['ButtonModalMainUi', <ButtonModalMainUi>Go</ButtonModalMainUi>],
  ['ButtonModalMinorUi', <ButtonModalMinorUi>Go</ButtonModalMinorUi>],
  ['ButtonModalCancelUi', <ButtonModalCancelUi>Go</ButtonModalCancelUi>],
  ['SelectorMainUi', <SelectorMainUi label="Size" options={['S']} />],
  ['ComboBoxSelectorUi', <ComboBoxSelectorUi label="Size" options={['S']} />],
  ['TextFieldMainUi', <TextFieldMainUi label="Title" />],
  ['FileUpload', <FileUpload />],
  ['FileUpload in progress', <FileUpload isUploading />],
  ['ListView', <ListView items={[{ name: 'a' }]} isPerformant={false} />],
  [
    'ModalDialog',
    <ModalDialog
      testId="dialog"
      title="Title"
      buttons={['OK']}
      dialogProps={{ open: true }}
      handleAction={jest.fn()}
    />,
  ],
  ['FormFieldArray', list],
  ['FileFormFieldArray', fileList],
  ['DynamicSelectorFieldGroup', record()],
  ['MultiSelectButton', <MultiSelectButton topicId="record" />],
  ['Form', <Form formFields={<i />} instructions="Fill in the form" />],
  ['MiniForm', miniForm(FormCrudType.edit)],
  ['MiniForm in view mode', miniForm(FormCrudType.view)],
  ['SharedFormWithProvider', sharedForm(FormCrudType.edit)],
  ['SharedFormWithProvider in view mode', sharedForm(FormCrudType.view)],
  ['SharedFormWithProvider with steps', steppedForm(FormCrudType.edit)],
  ['AuCTF', <AuCTF auProps={{ activeTab: 0 }} content={ctf} />],
  [
    'CollapsibleThing',
    <CollapsibleThing
      admonitionType="note"
      keyPrefix="accordion"
      lookupState={{ current: { accordions: 0 } }}
    >
      Text
    </CollapsibleThing>,
  ],
];

// Two activities or two forms on one page use the same components.
it.each(components)('%s repeats no id when it is used twice', (_, element) => {
  // The second copy gets its own state objects, as a second use on a page would.
  renderEach(element, element);

  expect(repeatedIds()).toEqual([]);
});

it('repeats no id when two menus are open', () => {
  renderEach(
    <ButtonOptions menuOptions={['One']} />,
    <ButtonOptions>
      <p>Two</p>
    </ButtonOptions>,
  );
  screen.getAllByRole('button').forEach((button) => fireEvent.click(button));

  expect(screen.getByText('One')).toBeTruthy();
  expect(screen.getByText('Two')).toBeTruthy();
  expect(repeatedIds()).toEqual([]);
});

it('repeats no id when two info messages are open', async () => {
  renderEach(
    <ButtonInfoField message="One" />,
    <ButtonInfoField message="Two" />,
  );
  screen
    .getAllByRole('button')
    .forEach((button) => fireEvent.mouseEnter(button.parentElement as Element));

  expect(await screen.findByText('One')).toBeTruthy();
  expect(await screen.findByText('Two')).toBeTruthy();
  expect(repeatedIds()).toEqual([]);
});

it.each([1, 2])('opens the file chooser of upload %i', (number) => {
  renderEach(<FileUpload />, <FileUpload />);
  const opened: EventTarget[] = [];
  screen
    .getAllByTestId('file-upload')
    .forEach((input) =>
      input.addEventListener('click', () => opened.push(input)),
    );

  fireEvent.click(inCopy(number).getByRole('button'));

  expect(opened).toEqual([inCopy(number).getByTestId('file-upload')]);
});

it.each([1, 2])('focuses the answer of activity %i after a reset', (number) => {
  const element = <AuCTF auProps={{ activeTab: 0 }} content={ctf} />;
  renderEach(element, element);
  const answer = inCopy(number).getByRole('textbox', { name: /^Answer/ });
  answer.blur();

  fireEvent.click(inCopy(number).getByRole('button', { name: 'Reset All' }));

  expect(document.activeElement).toBe(answer);
});

describe('two activities on one page', () => {
  const activity = (
    quizId: string,
    auProps: React.ComponentProps<typeof AuCTF>['auProps'] = {},
    questions = ['One?', 'Two?'],
  ) => (
    <AuCTF
      auProps={{ activeTab: 0, ...auProps }}
      content={{
        ...ctf,
        cmi5QuizId: quizId,
        questions: questions.map((question) => ({
          ...ctf.questions[0],
          cmi5QuestionId: question,
          question,
        })),
      }}
    />
  );
  const answerIn = (number: number) =>
    inCopy(number).getByRole<HTMLTextAreaElement>('textbox', {
      name: /^Answer/,
    });
  const press = (number: number, name: string) =>
    fireEvent.click(inCopy(number).getByRole('button', { name }));
  const waitForSelection = () => act(() => jest.advanceTimersByTime(100));

  let selected: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers();
    selected = jest.spyOn(HTMLTextAreaElement.prototype, 'select');
    // The test environment does not have this browser function.
    Element.prototype.checkVisibility = function () {
      for (let e: Element | null = this; e; e = e.parentElement) {
        if (getComputedStyle(e).display === 'none') return false;
      }
      return this.isConnected;
    };
  });
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'checkVisibility');
    selected.mockRestore();
    jest.useRealTimers();
  });

  /** Expects the focus and every selection since the last clear in one activity. */
  const expectOnlyIn = (number: number) => {
    expect(document.activeElement).toBe(answerIn(number));
    waitForSelection();
    expect(document.activeElement).toBe(answerIn(number));
    expect(new Set(selected.mock.contexts)).toEqual(
      new Set([answerIn(number)]),
    );
  };

  /** This makes an activity whose saved answer to its second question arrives on demand. */
  const activityWithSavedAnswer = (quizId: string) => {
    let deliver: (state: CTFState) => void = () => undefined;
    const saved = new Promise<CTFState>((resolve) => {
      deliver = resolve;
    });
    const getActivityCache = () => saved;
    const restore = (changes?: Partial<CTFState>) =>
      act(async () =>
        deliver({
          ctfId: quizId,
          slideNumber: 0,
          currentQuestion: 1,
          answers: { 1: 'saved' },
          grades: {},
          score: 0,
          submitted: false,
          ...changes,
        }),
      );
    return { element: activity(quizId, { getActivityCache }), restore };
  };
  const empty = activity('empty', {}, []);
  const inPanel = (element: ReactElement, isHidden: boolean) => (
    <div style={{ display: isHidden ? 'none' : undefined }}>{element}</div>
  );
  const correct = {
    currentQuestion: 0,
    answers: { 0: 'a' },
    grades: { 0: 1 as const },
  };

  it('selects only the answer of the first activity at the start', () => {
    renderTogether(activity('first'), activity('second'));
    waitForSelection();

    expect(selected.mock.contexts).toEqual([answerIn(1)]);
  });

  it('selects the first answer at the start if an earlier activity has none', () => {
    renderTogether(empty, activity('second'), activity('third'));
    waitForSelection();

    expect(selected.mock.contexts).toEqual([answerIn(2)]);
  });

  it.each([
    ['before anyone used it', false],
    ['after the learner used it', true],
  ])('passes on when the first activity is removed %s', async (_, isUsed) => {
    const second = activityWithSavedAnswer('second');
    const show = renderTogether(activity('first'), second.element);
    if (isUsed) press(1, 'Reset All');
    waitForSelection();

    show(<></>, second.element);
    selected.mockClear();
    await second.restore();

    expect(answerIn(2).value).toBe('saved');
    expectOnlyIn(2);
  });

  it('selects the first visible answer at the start', () => {
    renderTogether(inPanel(activity('first'), true), activity('second'));
    waitForSelection();

    expect(selected.mock.contexts).toEqual([answerIn(2)]);
  });

  it('passes on when the used activity is hidden', async () => {
    const second = activityWithSavedAnswer('second');
    const show = renderTogether(
      inPanel(activity('first'), false),
      second.element,
    );
    press(1, 'Reset All');
    waitForSelection();

    show(inPanel(activity('first'), true), second.element);
    selected.mockClear();
    await second.restore();

    expectOnlyIn(2);
  });

  it('passes on when the used answer is correct and disabled', async () => {
    const first = activityWithSavedAnswer('first');
    const second = activityWithSavedAnswer('second');
    renderEach(first.element, second.element);
    waitForSelection();
    await first.restore(correct);
    expect(answerIn(1).disabled).toBe(true);
    selected.mockClear();

    await second.restore();

    expectOnlyIn(2);
  });

  it('leaves the focus on a button in use next to a disabled answer', async () => {
    const first = activityWithSavedAnswer('first');
    const second = activityWithSavedAnswer('second');
    renderEach(first.element, second.element);
    await first.restore(correct);
    waitForSelection();
    const reset = inCopy(1).getByRole('button', { name: 'Reset All' });
    act(() => reset.focus());
    selected.mockClear();

    await second.restore();
    waitForSelection();

    expect(document.activeElement).toBe(reset);
    expect(selected).not.toHaveBeenCalled();
  });

  it('passes on to an activity that gets another quiz', () => {
    const show = renderTogether(activity('first'), activity('second'));
    press(2, 'next-question');
    waitForSelection();
    selected.mockClear();

    show(activity('another'), <></>);

    expectOnlyIn(1);
  });

  it('stays with the used answer after a click where there is none', async () => {
    const second = activityWithSavedAnswer('second');
    renderTogether(activity('first'), second.element, empty);
    press(2, 'Reset All');
    fireEvent.click(inCopy(3).getByText('No Questions Found'));
    waitForSelection();
    selected.mockClear();

    await second.restore();

    expectOnlyIn(2);
  });

  describe.each([
    ['a right click', '[MouseRight]'],
    ['a press that is not released yet', '[MouseLeft>]'],
  ])('stays with the answer that got the focus by %s', (_, keys) => {
    const pasteInFirst = async () => {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      press(2, 'Reset All');
      waitForSelection();
      await user.pointer({ target: answerIn(1), keys });
      await user.paste('draft');
      expect(answerIn(1).value).toBe('draft');
      selected.mockClear();
    };

    it('when the other activity gets another quiz', async () => {
      const show = renderTogether(activity('first'), activity('second'));
      await pasteInFirst();

      show(activity('first'), activity('another'));

      expect(document.activeElement).toBe(answerIn(1));
      waitForSelection();
      expect(document.activeElement).toBe(answerIn(1));
    });

    it('when the saved answer of the other activity arrives', async () => {
      const second = activityWithSavedAnswer('second');
      renderTogether(activity('first'), second.element);
      await pasteInFirst();

      await second.restore();

      expectOnlyIn(1);
    });
  });

  it('stays with a button that got the focus by the Tab key', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const show = renderTogether(activity('first'), activity('second'));
    press(2, 'Reset All');
    waitForSelection();
    act(() => inCopy(2).getAllByRole('button')[0].focus());
    await user.tab({ shift: true });
    const reset = inCopy(1).getByRole('button', { name: 'Reset All' });
    expect(document.activeElement).toBe(reset);

    show(activity('first'), activity('another'));
    waitForSelection();

    expect(document.activeElement).toBe(reset);
  });

  it.each([
    [1, 2],
    [2, 1],
  ])('stays in activity %i, also after activity %i was used', (used, other) => {
    renderTogether(activity('first'), activity('second'));
    waitForSelection();

    press(other, 'next-question');
    waitForSelection();
    selected.mockClear();
    press(used, 'previous-question');
    expectOnlyIn(used);

    selected.mockClear();
    press(used, 'next-question');
    expectOnlyIn(used);

    selected.mockClear();
    press(used, 'Reset All');
    expectOnlyIn(used);

    selected.mockClear();
    fireEvent.click(inCopy(used).getByText('Two?', { selector: 'h6' }));
    expectOnlyIn(used);

    // A reset on the first question moves nothing, so it must not claim a later move.
    press(other, 'Reset All');
    press(other, 'Reset All');
    waitForSelection();
    selected.mockClear();
    fireEvent.keyDown(answerIn(used), { key: 'ArrowRight' });
    expectOnlyIn(used);
  });
});

it('focuses the select button of the record that asks for the focus', () => {
  renderEach(record(), record(true));

  expect(document.activeElement).toBe(
    inCopy(2).getByRole('button', { name: 'select-record' }),
  );
});

it.each([
  ['combobox', <SelectorMainUi label="Size" options={['S']} />],
  ['combobox', <ComboBoxSelectorUi label="Size" options={['S']} />],
  ['textbox', <TextFieldMainUi label="Size" />],
])('labels the %s of each copy', (role, element) => {
  renderEach(element, element);

  for (const number of [1, 2]) {
    const field = inCopy(number).getByRole(role, { name: /^Size/ });
    fireEvent.click(inCopy(number).getByText('Size', { selector: 'label' }));
    if (field.tagName === 'INPUT') {
      const label = inCopy(number).getByText('Size', { selector: 'label' });
      expect((label as HTMLLabelElement).control).toBe(field);
    } else {
      expect(document.activeElement).toBe(field);
    }
  }
});

it('names the content of a collapsible block after its title', () => {
  const block = (title: string) => (
    <CollapsibleThing
      admonitionType="note"
      defaultOpen
      keyPrefix="accordion"
      lookupState={{ current: { accordions: 0 } }}
    >
      <p className="collapsible-title">{title}</p>
      <p>Text</p>
    </CollapsibleThing>
  );
  renderEach(block('First'), block('Second'));

  for (const title of ['First', 'Second']) {
    const content = screen.getByRole('region', { name: title });
    const button = screen.getByRole('button', { name: title });
    expect(button.getAttribute('aria-controls')).toBe(content.id);
  }
});

// Tests and scripts find the components by these names.
it.each([
  ['main-button', <ButtonMainUi />],
  ['minor-button', <ButtonMinorUi />],
  ['modal-main-button', <ButtonAlertUi />],
  ['chip-button', <ButtonChipUi />],
  ['loading-button', <ButtonLoadingUi />],
  ['main-button', <ButtonSelectUi />],
  ['modal-main-button', <ButtonModalMainUi />],
  ['modal-minor-button', <ButtonModalMinorUi />],
  ['modal-minor-button', <ButtonModalCancelUi />],
  ['selector', <SelectorMainUi options={['S']} />],
  ['combo-box-undefined', <ComboBoxSelectorUi options={['S']} />],
  ['field', <TextFieldMainUi />],
  ['field-field', <TextFieldMainUi />],
  ['file-upload', <FileUpload />],
  ['item_list', <ListView items={[]} />],
  ['select-record-0', record()],
  ['select-multiple', <MultiSelectButton topicId="record" />],
  ['add-button', list],
  ['reorder-button', list],
  ['delete-all-button', list],
  ['cancel-button', miniForm(FormCrudType.edit)],
  ['submit-button', miniForm(FormCrudType.edit)],
  ['close-button', miniForm(FormCrudType.view)],
  ['cancel-button', sharedForm(FormCrudType.edit)],
  ['submit-button', sharedForm(FormCrudType.edit)],
  ['close-button', sharedForm(FormCrudType.view)],
  ['cancel-button', steppedForm(FormCrudType.edit)],
  ['prev-step', steppedForm(FormCrudType.edit)],
  ['next-step', steppedForm(FormCrudType.edit)],
  ['submit-button', steppedForm(FormCrudType.edit)],
  ['close-button', steppedForm(FormCrudType.view)],
  ['ctf-submit-answer', <AuCTF auProps={{}} content={ctf} />],
  ['ctf-reset', <AuCTF auProps={{}} content={ctf} />],
])('keeps the test id %s', (testId, element) => {
  renderEach(element);

  expect(screen.getByTestId(testId)).toBeTruthy();
});

it.each([
  ['ButtonMainUi', <ButtonMainUi id="mine" />],
  ['ButtonMinorUi', <ButtonMinorUi id="mine" />],
  ['ButtonAlertUi', <ButtonAlertUi props={{ id: 'mine' }} />],
  ['ButtonChipUi', <ButtonChipUi id="mine" />],
  ['ButtonLoadingUi', <ButtonLoadingUi id="mine" />],
  ['ButtonSelectUi', <ButtonSelectUi id="mine" />],
  ['ButtonModalMainUi', <ButtonModalMainUi id="mine" />],
  ['ButtonModalMinorUi', <ButtonModalMinorUi id="mine" />],
  ['ButtonModalCancelUi', <ButtonModalCancelUi id="mine" />],
  ['MultiSelectButton', <MultiSelectButton id="mine" topicId="record" />],
  ['ListView', <ListView testId="mine" items={[]} />],
])('%s keeps the id that its caller passes', (_, element) => {
  renderEach(element);

  expect(screen.getByTestId('mine').id).toBe('mine');
});

it('keeps the ids that callers pass to fields', () => {
  renderEach(
    <>
      <SelectorMainUi id="my-size" options={['S']} />
      <ComboBoxSelectorUi id="my-colour" options={['Red']} />
      <TextFieldMainUi id="my-title" />
      <FileUpload testId="my-upload" />
      <ListView testId="my-list" items={[{ name: 'a' }]} isPerformant={false} />
    </>,
  );

  for (const [id, testId] of [
    ['my-size', 'my-size'],
    ['combo-box-my-colour', 'combo-box-my-colour'],
    ['my-title', 'field-my-title'],
    ['my-upload-input', 'my-upload'],
    ['my-list-0', 'my-list'],
  ]) {
    const element = document.getElementById(id) as HTMLElement;
    const named = screen.getByTestId(testId);
    expect(named.contains(element) || element.contains(named)).toBe(true);
  }
});

it('starts the rows of a list anew when its test id changes', () => {
  const list = (testId: string, name: string) => (
    <ListView
      testId={testId}
      isPerformant={false}
      items={[{ name }]}
      renderItem={(item: { name: string }) => (
        <input aria-label="Name" defaultValue={item.name} />
      )}
    />
  );
  const { rerender } = render(list('one', 'first'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'draft' } });

  rerender(list('two', 'second'));

  expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('second');
});
