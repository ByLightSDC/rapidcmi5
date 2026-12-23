import { ReactElement } from 'react';
import { FieldValues, useForm } from 'react-hook-form';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { render, screen, within } from '@testing-library/react';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import { Theme, ThemeProvider } from '@mui/material/styles';
import { LoadingUi } from '../indicators/Loading';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
  ButtonModalMinorUi,
} from '../inputs/buttons/buttonsmodal';
import { FileUpload } from '../inputs/file-upload/FileUpload';
import {
  ComboBoxSelectorUi,
  SelectorMainUi,
} from '../inputs/selectors/selectors';
import { TextFieldMainUi } from '../inputs/textfields/textfields';
import { DynamicModal } from '../modals/DynamicModal';
import { ModalDialog } from '../modals/ModalDialog';
import { StepperUi } from '../navigation/stepper/Stepper';
import { commonAppSlice } from '../redux/commonAppReducer';
import { lightTheme } from '../styles/muiTheme';
import { darkTheme } from '../styles/muiThemeDark';
import { createProductTheme } from '../styles/theme';
import {
  ButtonCopyText,
  ButtonLoadingUi,
  ButtonMainUi,
  ButtonMinorUi,
  ButtonSelectUi,
} from '../utility/buttons';
import { Form } from './Form';
import { FormControlIntegerField } from './FormControlIntegerField';
import { FormControlPassword } from './FormControlPassword';
import { FormControlSelectField } from './FormControlSelectField';
import { FormControlTextField } from './FormControlTextField';
import { DelimStyle, FormFieldArray } from './FormFieldArray';

type Colour = [red: number, green: number, blue: number, alpha: number];

/** Reads a computed colour. It throws on a value it does not know, so a case cannot pass by accident. */
function parse(value: string): Colour {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex) {
    const n = Number.parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const parts = /^rgba?\(([^)]+)\)$/.exec(value)?.[1].split(',').map(Number);
  if (parts && parts.length >= 3 && parts.every(Number.isFinite)) {
    return [parts[0], parts[1], parts[2], parts[3] ?? 1];
  }
  throw new Error(`Not a colour: "${value}"`);
}

function blend(front: Colour, back: Colour): Colour {
  const mix = (index: 0 | 1 | 2) =>
    front[index] * front[3] + back[index] * (1 - front[3]);
  return [mix(0), mix(1), mix(2), 1];
}

function luminance([red, green, blue]: Colour) {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: Colour, b: Colour) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** The colour behind an element: every background from the page to the element, one over the other. */
function surfaceBehind(element: Element, page: string): Colour {
  const layers: Colour[] = [];
  for (
    let current: Element | null = element;
    current && current !== document.body;
    current = current.parentElement
  ) {
    const style = getComputedStyle(current);
    // The outlined MUI button names its background through a variable that only
    // its hover state sets.
    const variable = /^var\((--[\w-]+)\)$/.exec(style.backgroundColor)?.[1];
    const background = variable
      ? style.getPropertyValue(variable).trim()
      : style.backgroundColor;
    if (background && background !== 'transparent') {
      layers.push(parse(background));
    }
  }
  return layers.reduceRight((back, front) => blend(front, back), parse(page));
}

/** The text colour of an element. jsdom reports an inherited colour as the word itself. */
function textColour(element: Element): string {
  const { color } = getComputedStyle(element);
  return color === 'inherit' && element.parentElement
    ? textColour(element.parentElement)
    : color;
}

/** Contrast of the text of an element against what is painted behind it. */
function textContrast(element: Element, theme: Theme) {
  const style = getComputedStyle(element);
  const surface = surfaceBehind(element, theme.palette.background.default);
  // A disabled MUI input paints its value in the text fill colour.
  const colour =
    style.getPropertyValue('-webkit-text-fill-color') || textColour(element);
  return ratio(blend(parse(colour), surface), surface);
}

const themes: [string, Theme][] = [
  ['shared light', lightTheme],
  ['shared dark', darkTheme],
  ['product light', createProductTheme('light')],
  ['product dark', createProductTheme('dark')],
];

type FieldState = { error?: boolean; disabled?: boolean };

function Fields({ error = false, disabled = false }: FieldState) {
  const { control, setValue, trigger, watch } = useForm<FieldValues>({
    defaultValues: { name: 'Intro', level: 'easy', phrase: 'text', minutes: 5 },
  });
  const shared = { control, error, helperText: error ? 'Check this' : '' };
  return (
    <>
      <FormControlTextField
        {...shared}
        name="name"
        label="Name"
        readOnly={disabled}
      />
      <FormControlSelectField
        {...shared}
        name="level"
        label="Level"
        shouldDisableSelection={disabled}
      >
        {[
          <MenuItem key="easy" value="easy">
            Easy
          </MenuItem>,
        ]}
      </FormControlSelectField>
      <FormControlPassword
        {...shared}
        name="phrase"
        label="Phrase"
        readOnly={disabled}
        props={{ disabled }}
      />
      <FormControlIntegerField
        {...shared}
        name="minutes"
        label="Minutes"
        readOnly={disabled}
        setValue={setValue}
        trigger={trigger}
        watch={watch}
      />
      <TextFieldMainUi
        {...{ error, disabled }}
        id="filter"
        label="Filter"
        defaultValue="Slide"
        helperText={shared.helperText}
      />
      <SelectorMainUi
        id="block"
        label="Block"
        defaultValue="Tabs"
        options={['Tabs']}
        disabled={disabled}
        errorMessage={shared.helperText}
      />
      {!disabled && (
        <ComboBoxSelectorUi
          id="image"
          label="Image"
          defaultValue="map.png"
          options={['map.png']}
          error={error}
          helperText={shared.helperText}
        />
      )}
    </>
  );
}

const store = configureStore({
  reducer: { commonApp: commonAppSlice.reducer },
});

function ListField() {
  const formMethods = useForm<FieldValues>({
    defaultValues: { tags: ['network', 'security'] },
  });
  return (
    <FormFieldArray
      allowSingleItemView
      arrayFieldName="tags"
      defaultValues=""
      delimStyle={DelimStyle.Box}
      errors={{ tags: { message: 'Remove one tag.' } }}
      formMethods={formMethods}
      title="Tags"
    />
  );
}

/** Every value, label and helper text of the rendered fields. */
function fieldTexts() {
  const texts = document.querySelectorAll(
    '.MuiInputBase-input, .MuiInputLabel-root, .MuiFormHelperText-root',
  );
  return Array.from(texts).filter(
    (element) =>
      element.textContent ||
      (element instanceof HTMLInputElement && element.value),
  );
}

describe.each(themes)('the shared controls in the %s theme', (_name, theme) => {
  const show = (ui: ReactElement) =>
    render(
      <ThemeProvider theme={theme}>
        <Box sx={{ color: 'text.primary' }}>{ui}</Box>
      </ThemeProvider>,
    );

  it.each<[string, FieldState, number]>([
    ['editable', {}, 14],
    ['in error', { error: true }, 21],
    ['disabled or read only', { disabled: true }, 12],
  ])(
    'keeps the text of fields that are %s readable',
    (_state, state, count) => {
      show(<Fields {...state} />);
      const texts = fieldTexts();
      expect(texts).toHaveLength(count);
      texts.forEach((text) =>
        expect(textContrast(text, theme)).toBeGreaterThanOrEqual(4.5),
      );
    },
  );

  it('outlines an editable field', () => {
    show(<TextFieldMainUi id="filter" label="Filter" />);
    const outline = document.querySelector('fieldset');
    if (!outline) throw new Error('The field has no outline.');
    expect(
      ratio(
        parse(getComputedStyle(outline).borderTopColor),
        parse(theme.palette.background.default),
      ),
    ).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ['main', <ButtonMainUi>Go</ButtonMainUi>],
    ['main, disabled', <ButtonMainUi disabled>Go</ButtonMainUi>],
    ['select', <ButtonSelectUi>Go</ButtonSelectUi>],
    ['select, disabled', <ButtonSelectUi disabled>Go</ButtonSelectUi>],
    ['minor', <ButtonMinorUi>Go</ButtonMinorUi>],
    ['minor with a tooltip', <ButtonMinorUi tooltip="Help">Go</ButtonMinorUi>],
    ['dialog main', <ButtonModalMainUi>Go</ButtonModalMainUi>],
    [
      'dialog main, disabled',
      <ButtonModalMainUi disabled>Go</ButtonModalMainUi>,
    ],
    ['dialog minor', <ButtonModalMinorUi>Go</ButtonModalMinorUi>],
    [
      'dialog minor, disabled',
      <ButtonModalMinorUi disabled>Go</ButtonModalMinorUi>,
    ],
    ['dialog cancel', <ButtonModalCancelUi>Go</ButtonModalCancelUi>],
    [
      'dialog cancel, disabled',
      <ButtonModalCancelUi disabled>Go</ButtonModalCancelUi>,
    ],
    ['loading, at rest', <ButtonLoadingUi loading={false}>Go</ButtonLoadingUi>],
    [
      'loading, disabled',
      <ButtonLoadingUi loading={false} disabled>
        Go
      </ButtonLoadingUi>,
    ],
  ])('keeps the label of the %s button readable', (_button, ui) => {
    show(ui);
    expect(
      textContrast(screen.getByRole('button', { name: 'Go' }), theme),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('shows the loading text alone while a button is loading', () => {
    show(<ButtonLoadingUi loadingText="Saving">Create</ButtonLoadingUi>);
    const button = screen.getByRole('button');
    expect(parse(getComputedStyle(button).color)[3]).toBe(0);
    expect(
      textContrast(within(button).getByText('Saving'), theme),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('draws the copy icon in the colour of the text around it', () => {
    show(
      <div style={{ color: theme.palette.primary.contrastText }}>
        <ButtonCopyText name="copy" text="id" />
      </div>,
    );
    expect(parse(textColour(screen.getByTestId('ContentCopyIcon')))).toEqual(
      parse(theme.palette.primary.contrastText),
    );
  });

  it('keeps the loading message, the stepper and the form headings readable', () => {
    show(
      <>
        <LoadingUi message="Loading" />
        <StepperUi
          title="New course"
          steps={['Details', 'Review']}
          completed={[false, false]}
          disabled={[false, false]}
          activeStep={0}
        />
        <Form
          title="Course"
          subTitle="Draft"
          instructions="Name it."
          formFields={null}
        />
      </>,
    );
    ['Loading', 'New course', 'Details', 'Course', 'Draft', 'Name it.'].forEach(
      (text) =>
        expect(
          textContrast(screen.getByText(text), theme),
        ).toBeGreaterThanOrEqual(4.5),
    );
    const spinner = screen.getByRole('progressbar');
    expect(textContrast(spinner, theme)).toBeGreaterThanOrEqual(3);
  });

  it('keeps the texts of a list field readable and outlines its box', () => {
    show(
      <Provider store={store}>
        <ListField />
      </Provider>,
    );
    const texts = [
      ...fieldTexts(),
      ...[/^Tags/, 'Remove one tag.', '1', '2'].map((text) =>
        screen.getByText(text),
      ),
    ];
    expect(texts.length).toBeGreaterThanOrEqual(6);
    texts.forEach((text) =>
      expect(textContrast(text, theme)).toBeGreaterThanOrEqual(4.5),
    );
    const number = screen.getByText('1').parentElement;
    if (!number) throw new Error('The item number has no box.');
    expect(
      ratio(
        parse(getComputedStyle(number).borderColor),
        surfaceBehind(number, theme.palette.background.default),
      ),
    ).toBeGreaterThanOrEqual(3);
  });

  it('keeps the texts of the file upload readable', () => {
    show(<FileUpload testId="file" />);
    ['Select File ...', 'No file selected'].forEach((text) =>
      expect(
        textContrast(screen.getByText(text), theme),
      ).toBeGreaterThanOrEqual(4.5),
    );
  });

  it('keeps the texts of a dialog readable and lets a long form scroll', () => {
    show(
      <ModalDialog
        dialogProps={{ open: true }}
        title="Delete"
        message="The lesson goes."
        buttons={['Cancel', 'Remove']}
      />,
    );
    ['Delete', 'The lesson goes.', 'Cancel', 'Remove'].forEach((text) =>
      expect(
        textContrast(screen.getByText(text), theme),
      ).toBeGreaterThanOrEqual(4.5),
    );
    const content = screen.getByText('The lesson goes.').parentElement;
    if (!content) throw new Error('The dialog has no content.');
    expect(getComputedStyle(content).overflowY).toBe('auto');
  });

  it('keeps the texts of the selection dialog readable', () => {
    show(
      <DynamicModal<string>
        open
        multiSelect
        onClose={() => undefined}
        onSelect={() => undefined}
        fetchItems={() => ({
          body: { data: ['Router'], totalCount: 60, totalPages: 3 },
          error: undefined,
          isPending: false,
        })}
        getItemId={(item) => item}
        renderItem={(item) => <span>{item}</span>}
      />,
    );
    ['Select Item', 'Router', '1 / 3', 'Cancel', 'Add 0 items'].forEach(
      (text) =>
        expect(
          textContrast(screen.getByText(text), theme),
        ).toBeGreaterThanOrEqual(4.5),
    );
  });
});
