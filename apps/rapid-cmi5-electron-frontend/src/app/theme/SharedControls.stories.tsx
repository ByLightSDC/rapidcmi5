import { ReactNode } from 'react';
import { FieldValues, useForm } from 'react-hook-form';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import * as yup from 'yup';
import { configureStore } from '@reduxjs/toolkit';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ThemeProvider } from '@mui/material/styles';
import {
  ButtonCopyText,
  ButtonInfoField,
  ButtonLoadingUi,
  ButtonMainUi,
  ButtonMinorUi,
  ButtonModalCancelUi,
  ButtonModalMainUi,
  ButtonModalMinorUi,
  ButtonSelectUi,
  ComboBoxSelectorUi,
  commonAppReducer,
  DynamicModal,
  DelimStyle,
  DynamicSelectorFieldGroup,
  FileUpload,
  FormControlIntegerField,
  FormControlPassword,
  FormControlSelectField,
  FormControlTextField,
  FormControlUIProvider,
  FormCrudType,
  FormFieldArray,
  LoadingUi,
  MiniForm,
  ModalDialog,
  OverflowTypography,
  RapidCmi5Icon,
  ReadOnlyTextField,
  SelectorMainUi,
  StepperUi,
  TextFieldMainUi,
  darkTheme,
} from '@rapid-cmi5/ui';

const noAction = () => undefined;

function Page({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        bgcolor: 'background.default',
        color: 'text.primary',
        p: 'var(--rc-page-pad)',
        minHeight: '100vh',
      }}
    >
      <Stack sx={{ gap: 'var(--rc-panel-pad)', maxWidth: 720 }}>
        {children}
      </Stack>
    </Box>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" aria-label={title}>
      <Typography variant="h5" sx={{ mb: 'var(--rc-gap)' }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}

function Row({ children }: { children: ReactNode }) {
  return (
    <Stack
      direction="row"
      sx={{ gap: 'var(--rc-gap)', flexWrap: 'wrap', alignItems: 'center' }}
    >
      {children}
    </Stack>
  );
}

const levels = [
  <MenuItem key="beginner" value="beginner">
    Beginner
  </MenuItem>,
  <MenuItem key="advanced" value="advanced">
    Advanced
  </MenuItem>,
];

type FieldState = 'ready' | 'error' | 'disabled';

function Fields({ state }: { state: FieldState }) {
  const { control, setValue, trigger, watch } = useForm<FieldValues>({
    defaultValues: {
      name: 'Getting started',
      level: 'beginner',
      phrase: 'example',
      minutes: 15,
    },
  });
  const error = state === 'error';
  const disabled = state === 'disabled';
  const helperText = error ? 'Check this value.' : '';
  return (
    <Stack>
      <FormControlTextField
        control={control}
        name="name"
        label="Lesson name"
        error={error}
        helperText={helperText}
        readOnly={disabled}
      />
      <FormControlSelectField
        control={control}
        name="level"
        label="Level"
        error={error}
        helperText={helperText}
        shouldDisableSelection={disabled}
      >
        {levels}
      </FormControlSelectField>
      <FormControlPassword
        control={control}
        name="phrase"
        label="Pass phrase"
        error={error}
        helperText={helperText}
        readOnly={disabled}
        props={{ disabled }}
      />
      <FormControlIntegerField
        control={control}
        name="minutes"
        label="Minutes"
        error={error}
        helperText={helperText}
        readOnly={disabled}
        setValue={setValue}
        trigger={trigger}
        watch={watch}
      />
      <TextFieldMainUi
        id={`filter-${state}`}
        label="Filter"
        defaultValue="Slide one"
        isFullWidth
        error={error}
        helperText={helperText}
        disabled={disabled}
      />
    </Stack>
  );
}

const store = configureStore({ reducer: { commonApp: commonAppReducer } });

/** The field that names a chosen record, with its select button. */
function RecordField() {
  const formMethods = useForm<FieldValues>({
    defaultValues: { record: { name: 'Workstation', value: 'record-1' } },
  });
  return (
    <Provider store={store}>
      <MemoryRouter>
        <DynamicSelectorFieldGroup
          crudType={FormCrudType.edit}
          formProps={{
            formMethods,
            fieldName: 'record',
            indexedArrayField: 'record',
            indexedErrors: undefined,
            placeholder: '',
            readOnly: false,
            rowIndex: 0,
          }}
          inspectorProps={{ shouldFetch: false, shouldResolve: false }}
          isKeyValue
          itemName="Record"
          queryKey="record"
          shouldShowLabelText
          topicId="record"
        />
      </MemoryRouter>
    </Provider>
  );
}

function ListField({ delimStyle }: { delimStyle: DelimStyle }) {
  const formMethods = useForm<FieldValues>({
    defaultValues: { tags: ['network', 'security'] },
  });
  return (
    <FormFieldArray
      allowReOrder
      allowSingleItemView
      arrayFieldName="tags"
      defaultValues=""
      delimStyle={delimStyle}
      errors={{ tags: { message: 'Remove one tag.' } }}
      formMethods={formMethods}
      title="Tags"
    />
  );
}

export default {
  title: 'Theme/Shared controls',
  parameters: { layout: 'fullscreen' },
};

export const FormFields = {
  render: () => (
    <Page>
      <Group title="Editable">
        <Fields state="ready" />
      </Group>
      <Group title="With an error">
        <Fields state="error" />
      </Group>
      <Group title="Disabled or read only">
        <Fields state="disabled" />
        <ReadOnlyTextField
          fieldName="course"
          fieldLabel="Course"
          fieldValue="Read only and focusable"
          props={{ disabled: false }}
        />
      </Group>
      <Group title="Chosen record">
        <RecordField />
      </Group>
    </Page>
  ),
};

export const ListFields = {
  render: () => (
    <Provider store={store}>
      <Page>
        <ListField delimStyle={DelimStyle.Box} />
        <ListField delimStyle={DelimStyle.Divider} />
      </Page>
    </Provider>
  ),
};

const courseSchema = yup.object({ title: yup.string().required() });

export const FormOnPaper = {
  render: () => (
    <Page>
      <FormControlUIProvider>
        <MiniForm
          dataCache={{ title: 'Network basics' }}
          formTitle="Course details"
          instructions="Name the course before you publish it."
          showPaper
          validationSchema={courseSchema}
          doAction={noAction}
          getFormFields={({ control }) => (
            <FormControlTextField
              control={control}
              name="title"
              label="Title"
            />
          )}
        />
      </FormControlUIProvider>
    </Page>
  ),
};

export const Buttons = {
  render: () => (
    <Page>
      <Group title="Main and select">
        <Row>
          <ButtonMainUi>Submit</ButtonMainUi>
          <ButtonMainUi disabled>Submit disabled</ButtonMainUi>
          <ButtonSelectUi>Select</ButtonSelectUi>
          <ButtonSelectUi disabled>Select disabled</ButtonSelectUi>
        </Row>
      </Group>
      <Group title="Minor">
        <Row>
          <ButtonMinorUi>Preview</ButtonMinorUi>
          <ButtonMinorUi tooltip="Opens a preview">With tooltip</ButtonMinorUi>
          <ButtonMinorUi disabled>Preview disabled</ButtonMinorUi>
        </Row>
      </Group>
      <Group title="Dialog">
        <Row>
          <ButtonModalMainUi>Apply</ButtonModalMainUi>
          <ButtonModalMainUi disabled>Apply disabled</ButtonModalMainUi>
          <ButtonModalMinorUi>Choose</ButtonModalMinorUi>
          <ButtonModalMinorUi disabled>Choose disabled</ButtonModalMinorUi>
          <ButtonModalCancelUi>Cancel</ButtonModalCancelUi>
          <ButtonModalCancelUi disabled>Cancel disabled</ButtonModalCancelUi>
        </Row>
      </Group>
      <Group title="With a loading state">
        <Row>
          <ButtonLoadingUi loading={false}>Create</ButtonLoadingUi>
          <ButtonLoadingUi loading={false} disabled>
            Create disabled
          </ButtonLoadingUi>
          <ButtonLoadingUi loadingText="Saving">Create</ButtonLoadingUi>
        </Row>
      </Group>
      <Group title="Help and copy">
        <Row>
          <ButtonInfoField message="Shown to the learner." />
          <ButtonCopyText name="copy-name" text="Network basics" />
          <Box sx={{ width: 160 }}>
            <OverflowTypography title="Hover for the identifier" uuid="id-1" />
          </Box>
        </Row>
      </Group>
    </Page>
  ),
};

export const Selectors = {
  render: () => (
    <Page>
      <SelectorMainUi
        label="Block type"
        defaultValue="Tabs"
        options={['Tabs', 'Steps']}
      />
      <SelectorMainUi
        disabled
        label="Block type, disabled"
        defaultValue="Tabs"
        options={['Tabs', 'Steps']}
      />
      <SelectorMainUi
        errorMessage="Choose a block type."
        label="Block type, with an error"
        defaultValue="Tabs"
        options={['Tabs', 'Steps']}
      />
      <ComboBoxSelectorUi
        id="image"
        label="Image"
        defaultValue="map.png"
        options={['map.png', 'plan.png']}
      />
      <ComboBoxSelectorUi
        id="image-read-only"
        label="Image, read only"
        defaultValue="map.png"
        options={['map.png']}
        readOnly
      />
    </Page>
  ),
};

export const FileUploads = {
  render: () => (
    <Page>
      <FileUpload testId="upload" />
      <FileUpload testId="upload-plain" buttonEmphasis={false} />
      <FileUpload testId="upload-disabled" enabled={false} />
      <FileUpload testId="upload-running" isUploading percentLoaded={40} />
    </Page>
  ),
};

export const Stepper = {
  render: () => (
    <Page>
      <StepperUi
        orientation="horizontal"
        title="New course"
        width="100%"
        activeStep={1}
        steps={['Details', 'Lessons', 'Review', 'Publish']}
        labels={['Done', 'Current', 'Has an error', 'Not ready']}
        completed={[true, false, false, false]}
        disabled={[false, false, false, true]}
        hasErrors={[false, false, true, false]}
      />
      <StepperUi
        orientation="vertical"
        title="New lesson"
        activeStep={0}
        steps={['Name', 'Slides']}
        completed={[false, false]}
        disabled={[false, true]}
      />
    </Page>
  ),
};

export const LoadingAndIcon = {
  render: () => (
    <Page>
      <LoadingUi message="Loading the course" />
      <Row>
        <RapidCmi5Icon />
        <Typography>RapidCMI5 mark</Typography>
      </Row>
      <ThemeProvider theme={darkTheme}>
        <Box sx={{ bgcolor: 'background.paper', p: 1 }}>
          <RapidCmi5Icon isDarkThemeOnly />
        </Box>
      </ThemeProvider>
    </Page>
  ),
};

type Item = { id: string; name: string };
const items: Item[] = ['Firewall', 'Router', 'Switch'].map((name) => ({
  id: name.toLowerCase(),
  name,
}));

function itemDialog(options: {
  data: Item[];
  error?: unknown;
  multiSelect?: boolean;
}) {
  return (
    <DynamicModal<Item>
      open
      title="Select a device"
      itemLabel="device"
      multiSelect={options.multiSelect}
      onClose={noAction}
      onSelect={noAction}
      fetchItems={() => ({
        body: {
          data: options.data,
          totalCount: options.data.length && 60,
          totalPages: options.data.length && 3,
        },
        error: options.error,
        isPending: false,
      })}
      getItemId={(item) => item.id}
      renderItem={(item) => (
        <Typography sx={{ p: 'var(--rc-row)' }}>{item.name}</Typography>
      )}
    />
  );
}

export const SelectionDialog = { render: () => itemDialog({ data: items }) };
export const MultipleSelectionDialog = {
  render: () => itemDialog({ data: items, multiSelect: true }),
};
export const EmptySelectionDialog = { render: () => itemDialog({ data: [] }) };
export const FailedSelectionDialog = {
  render: () =>
    itemDialog({ data: [], error: new Error('The list did not load.') }),
};

export const Dialog = {
  render: () => (
    <ModalDialog
      dialogProps={{ open: true }}
      title="Delete the lesson?"
      titleSeverity="warning"
      message="The lesson and its slides are removed from the course."
      alertTitle="Not deleted"
      alertMessage="The lesson could not be deleted."
      buttons={['Cancel', 'Keep a copy', 'Delete']}
      disabledButtons={['Keep a copy']}
    />
  ),
};

/** A form taller than the window has to scroll between the title and the buttons. */
export const LongDialog = {
  render: () => (
    <ModalDialog
      dialogProps={{ open: true }}
      title="Course settings"
      buttons={['Cancel', 'Save']}
    >
      <Stack sx={{ px: 'var(--rc-page-pad)' }}>
        {Array.from({ length: 30 }, (_, index) => (
          <TextFieldMainUi
            key={index}
            id={`setting-${index + 1}`}
            label={`Setting ${index + 1}`}
            defaultValue="Value"
            isFullWidth
          />
        ))}
      </Stack>
    </ModalDialog>
  ),
};
