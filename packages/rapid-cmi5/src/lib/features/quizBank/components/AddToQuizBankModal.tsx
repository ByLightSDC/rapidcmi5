import {
  EditorIcon,
  FormControlCheckboxField,
  FormControlUIProvider,
  FormStateType,
  isInputMethodKey,
  MiniForm,
  ModalDialog,
  useQuizBankApi,
} from '@rapid-cmi5/ui';
import { Tag } from 'lucide-react';
import * as yup from 'yup';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { Stack } from '@mui/system';
import Grid from '@mui/material/Grid2';
import { useState } from 'react';
import {
  Control,
  FieldValues,
  UseFormReturn,
  UseFormSetValue,
  useWatch,
} from 'react-hook-form';

import { QuizQuestion } from '@rapid-cmi5/cmi5-build-common';
import { FormatQuestionOptions, QuestionTypeChip } from './QuestionCard';

function TagInput({
  control,
  errorMessage,
  setValue,
}: {
  control: Control;
  errorMessage?: string;
  setValue: UseFormSetValue<FieldValues>;
}) {
  const tags = (useWatch({ control, name: 'tags' }) as string[]) ?? [];
  const [tagInput, setTagInput] = useState('');

  const handleTagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Enter only adds a tag here, so it never sends the form, even with no tag.
    if (e.key === 'Enter') {
      e.preventDefault();
    }
    // A key that an input method uses belongs to the text it composes.
    if (isInputMethodKey(e.nativeEvent)) {
      return;
    }
    if ((e.key === 'Enter' || e.key === ',') && tagInput.trim()) {
      e.preventDefault();
      const newTag = tagInput.trim().replace(/,$/, '');
      if (newTag && !tags.includes(newTag)) {
        setValue('tags', [...tags, newTag], {
          shouldDirty: true,
          shouldValidate: true,
        });
      }
      setTagInput('');
    }
  };

  const handleRemoveTag = (tag: string) => {
    setValue(
      'tags',
      tags.filter((t) => t !== tag),
      { shouldDirty: true, shouldValidate: true },
    );
  };

  return (
    <>
      <TextField
        fullWidth
        size="small"
        label="Tags — press Enter to add"
        placeholder="Add tag..."
        error={Boolean(errorMessage)}
        helperText={errorMessage}
        value={tagInput}
        onChange={(e) => setTagInput(e.target.value)}
        onKeyDown={handleTagKeyDown}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <EditorIcon as={Tag} small />
            </InputAdornment>
          ),
        }}
      />
      {tags.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
          {tags.map((tag) => (
            <Chip
              key={tag}
              label={tag}
              size="small"
              color="primary"
              variant="outlined"
              onDelete={() => handleRemoveTag(tag)}
            />
          ))}
        </Box>
      )}
    </>
  );
}

export function AddToQuizBankForm({
  question,
  closeModal,
}: {
  question: QuizQuestion;
  closeModal: () => void;
}) {
  const { createQuestion } = useQuizBankApi();

  const validationSchema = yup.object().shape({
    public: yup.boolean(),
    tags: yup
      .array()
      .of(yup.string().trim().max(50, 'Each tag must be 50 characters or less'))
      .max(20, 'You can add up to 20 tags'),
  });

  const doAction = async (data: { public?: boolean; tags?: string[] }) => {
    await createQuestion(data.public ?? false, data.tags ?? [], question);
    closeModal();
  };

  const getFormFields = (
    formMethods: UseFormReturn,
    formState: FormStateType,
  ): JSX.Element => {
    const { control, setValue } = formMethods;
    const { errors } = formState;
    // An error on a single tag is stored under its position in the list, so the
    // first one is shown when the list itself has no error.
    const tagErrors = errors?.tags;
    const tagsErrorMessage =
      tagErrors?.message ??
      (Array.isArray(tagErrors)
        ? tagErrors.find((tagError) => tagError?.message)?.message
        : undefined);

    return (
      <>
        <Grid size={12}>
          <Box
            sx={{
              border: 1,
              borderColor: 'divider',
              borderRadius: 2,
              p: 1.5,
              bgcolor: 'action.hover',
            }}
          >
            <Typography variant="h4" fontWeight={600} mb={1}>
              Question: {question.question}
            </Typography>
            <Stack direction="row" alignItems="center" spacing={1} mb={0.75}>
              <QuestionTypeChip type={question.type} />
            </Stack>
            <Divider sx={{ mb: 1 }} />
            <FormatQuestionOptions q={question} />
          </Box>
        </Grid>

        <Grid size={12} sx={{ paddingTop: 1 }}>
          <TagInput
            control={control}
            errorMessage={tagsErrorMessage}
            setValue={setValue}
          />
        </Grid>

        {/* Whether to show question to all users*/}
        <Grid size={12}>
          <FormControlCheckboxField
            control={control}
            name="public"
            label="Public"
            infoText="Public questions can be seen and used by other course authors."
          />
        </Grid>
      </>
    );
  };

  return (
    <ModalDialog
      inset
      title="Add to Quiz Bank"
      buttons={[]}
      dialogProps={{ open: true }}
      maxWidth="sm"
    >
      <FormControlUIProvider>
        <MiniForm
          dataCache={{
            public: true,
          }}
          doAction={doAction}
          getFormFields={getFormFields}
          instructions=""
          submitButtonText="Add to Bank"
          successToasterMessage="Question Added to Quiz Bank"
          onClose={closeModal}
          onCancel={closeModal}
          validationSchema={validationSchema}
        />
      </FormControlUIProvider>
    </ModalDialog>
  );
}

export default AddToQuizBankForm;
