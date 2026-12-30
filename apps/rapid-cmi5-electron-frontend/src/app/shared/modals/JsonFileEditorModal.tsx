/* eslint-disable react/jsx-no-useless-fragment */
import { Grid } from '@mui/system';
import { Button, Stack, Typography } from '@mui/material';
import * as yup from 'yup';
import { useCallback, useRef } from 'react';
import { UseFormReturn } from 'react-hook-form';

import {
  CommonAppModalState,
  FormControlTextField,
  FormControlUIProvider,
  FormStateType,
  MiniForm,
  ModalDialog,
  useToaster,
} from '@rapid-cmi5/ui';
import { lineOfMistake, reasonOf } from '../../settings/settingsChecks';

export type JsonEditorFormData = {
  jsonText: string;
};

const schemaWith = (findProblem: (text: string) => string | undefined) =>
  yup.object().shape({
    jsonText: yup
      .string()
      .required('JSON is required')
      .test('is-json', (value, { createError }) => {
        if (!value) return false;
        let message: string | undefined;
        try {
          JSON.parse(value);
          message = findProblem(value);
        } catch {
          message = `Invalid JSON. See line ${lineOfMistake(value)}.`;
        }
        return message ? createError({ message }) : true;
      }),
  });

function toPrettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}

export function JsonFileEditorModal({
  modalId,
  modalObj,
  title = 'Edit JSON',
  filename,
  initialJson,
  handleCloseModal,
  findProblem,
  handleSaveJson,
}: {
  modalId: string;
  modalObj: CommonAppModalState;

  title?: string;
  filename?: string;

  // either pass a parsed object or raw json string — both supported
  initialJson: unknown | string;

  handleCloseModal: () => void;

  /** Says what is wrong with a text that is valid JSON. */
  findProblem: (rawText: string) => string | undefined;

  /**
   * Stores the text, or fails with the reason why it was not stored. Gives
   * false when the author chose not to store it.
   */
  handleSaveJson: (rawText: string) => Promise<boolean>;
}) {
  const displayToaster = useToaster();
  const defaultData: JsonEditorFormData = {
    jsonText:
      typeof initialJson === 'string' ? initialJson : toPrettyJson(initialJson),
  };

  const savedText = useRef(defaultData.jsonText);
  const onCancel = () => handleCloseModal();
  const onClose = () => handleCloseModal();

  const saveJson = async ({ jsonText }: JsonEditorFormData) => {
    try {
      if (!(await handleSaveJson(jsonText))) return;
      savedText.current = jsonText;
      displayToaster({ message: 'JSON saved', severity: 'success' });
    } catch (error) {
      throw new Error(`Not saved. Your text is still here. ${reasonOf(error)}`);
    }
  };

  const getFormFields = useCallback(
    (formMethods: UseFormReturn, formState: FormStateType): JSX.Element => {
      const { control, setValue, getValues } = formMethods;
      const { errors } = formState;

      const formatJson = () => {
        const raw = getValues('jsonText');
        try {
          const parsed = JSON.parse(raw);
          setValue('jsonText', toPrettyJson(parsed), {
            shouldDirty: true,
            shouldValidate: true,
          });
        } catch {
          // let validation error show; do nothing
        }
      };

      return (
        <>
          <Grid size={12}>
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
            >
              <Typography variant="body2" color="text.secondary">
                {filename
                  ? `Editing: ${filename}`
                  : 'Paste or edit JSON below.'}
              </Typography>

              <Button size="small" variant="outlined" onClick={formatJson}>
                Format
              </Button>
            </Stack>
          </Grid>

          {/* The text scrolls in its field, so that what is wrong stays in view. */}
          <Grid size={12}>
            <FormControlTextField
              control={control}
              name="jsonText"
              label="JSON"
              required
              multiline
              minRows={12}
              maxRows={12}
              placeholder={'{\n  "example": true\n}\n'}
              error={Boolean(errors?.jsonText)}
              helperText={errors?.jsonText?.message}
              readOnly={false}
            />
          </Grid>
        </>
      );
    },
    [filename],
  );

  return (
    <ModalDialog
      inset
      title={title}
      testId={modalId}
      buttons={[]}
      dialogProps={{
        open: modalObj.type === modalId,
      }}
      maxWidth="md"
    >
      <FormControlUIProvider>
        <MiniForm
          dataCache={defaultData}
          discardMessage={({ jsonText }) =>
            jsonText === savedText.current
              ? undefined
              : 'Your edits to the player configuration will be lost.'
          }
          doAction={saveJson}
          instructions="Edit the JSON file contents. Save checks them first."
          submitButtonText="Save"
          onClose={onClose}
          onCancel={onCancel}
          getFormFields={getFormFields}
          validationSchema={schemaWith(findProblem)}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default JsonFileEditorModal;
