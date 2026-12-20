/* eslint-disable react/jsx-no-useless-fragment */
import { yupResolver } from '@hookform/resolvers/yup';
import Grid from '@mui/material/Grid2';
import { Alert, Box, Button, Stack, SxProps } from '@mui/material';
import {
  FocusEvent,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useForm, UseFormReturn, useWatch } from 'react-hook-form';
import { NumberSchema } from 'yup';

/* Icons */
import Check from '@mui/icons-material/Check';
import { AxiosError } from 'axios';
import { LoadingUi } from '../indicators/Loading';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
} from '../inputs/buttons/buttonsmodal';
import { FormStateType } from '../types/form';
import { FormControlUIContext } from './FormControlUIContext';
import Form from './Form';
import { registerAutoSave } from './autoSave';
import { FormCrudType } from '../redux/utils/types';
import { useToaster } from '../utility/useToaster';
import { ButtonLoadingUi } from '../utility/buttons';
import { OuterStyle } from '@rapid-cmi5/cmi5-build-common';

/**
* @typedef {Object} MiniFormProps
 * @property {number} [autoSaveDebounceTime = 3000] debounce auto save timer (milliseconds)
 * @property {FormCrudType} [crudType] Whther form is editable
 * @property {*} [dataCache] default data to populate form with
 * @property {(data: any) => void} [doAction] submit button action, typically save
 * @property {number | string} [formWidth] width 
 * @property {(formMethods: UseFormReturn, formState: FormStateType) => JSX.Element} getFormFields
 * @property {string} [formTitle] Title
 * @property {boolean} [shouldAutoSave] Whether form should auto save
 * @property {boolean} [shouldDisplaySave] Whether form should display cancel and save buttons
 * @property {boolean} [shouldCheckIsDirty] Whether form should disable save button if form fields arent dirty
 * @property {boolean} [shouldOverrideIsSubmitting] Whether form should ignore internal isSubmitting state and rely on isOverrideSubmitting prop injection instead
 * @property {boolean} [showPaper] Whether form style should color paper, if false, form inherits parent background
 * @property {string} [submitButtonText] Submit button text
 * @property {string} [failToasterMessage] Toaster to display if submit action fails
 * @property {string} [successToasterMessage] Toaster to display if submit action is successful
 * @property {JSX.Element} [titleEndChildren] 
 * @property {any} [validationSchema] Form validation yup schema
 * @property {void} [onCancel] Method to call to cancel form
 * @property {void} [onClose] Method to call to close form
 * @property {(isSuccess: boolean, data: any, message: string) => void} [onResponse] 

 */
export type MiniFormProps = {
  autoSaveDebounceTime?: number;
  className?: string;
  contextMenu?: JSX.Element;
  crudType?: FormCrudType;
  dataCache?: any;
  doAction?: (data: any) => Promise<void> | void;
  formWidth?: number | string | null;
  formMaxWidth?: number | string | null;
  formSxProps?: SxProps;
  instructions?: string;
  getFormFields: (
    formMethods: UseFormReturn,
    formState: FormStateType,
  ) => JSX.Element;

  formTitle?: string;
  loadingButtonText?: string;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
  savingButtonText?: string;
  shouldAutoSave?: boolean;
  shouldDisplaySave?: boolean;
  shouldCheckIsDirty?: boolean;
  shouldOverrideIsSubmitting?: boolean;
  showInternalError?: boolean;
  shouldShowAutoSaveIndicator?: boolean;
  showPaper?: boolean;
  submitButtonText?: string;
  failToasterMessage?: string;
  isOverrideSubmitting?: boolean;
  successToasterMessage?: string;
  titleEndChildren?: JSX.Element;
  validationSchema?: any;
  onCancel?: () => void;
  onClose?: () => void;
  onResponse?: (isSuccess: boolean, data: any, message: string) => void;
};
export function MiniForm({
  autoSaveDebounceTime = 500,
  className,
  contextMenu,
  crudType = FormCrudType.edit,
  dataCache,
  doAction,
  getFormFields,
  formTitle,
  formWidth,
  formSxProps = { margin: '12px' },
  instructions,
  loadingButtonText = 'Loading',
  isOverrideSubmitting = false,
  showInternalError = false,
  showPaper = false,
  shouldCheckIsDirty,
  shouldOverrideIsSubmitting = false,
  submitButtonText = 'Save',
  failToasterMessage,
  outerSx,
  outerStyle,
  savingButtonText = 'Saving',
  shouldAutoSave = false,
  shouldDisplaySave = true,
  shouldShowAutoSaveIndicator = true,
  successToasterMessage,
  titleEndChildren,
  validationSchema,
  onCancel,
  onClose,
  onResponse,
}: MiniFormProps) {
  const [initialData, setInitialData] = useState<any>(null);
  const { setFormMethods } = useContext(FormControlUIContext);
  const [submitError, setSubmitError] = useState<string | JSX.Element>('');
  const [isLoaded, setIsLoaded] = useState(false);
  const displayToaster = useToaster();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const debouncer = useRef<NodeJS.Timeout>();

  /**
   * Form Constants & Validation
   * @constant
   * @type {any}
   */
  const methods: UseFormReturn = useForm({
    // useMemo here so that when actual values are read in we "reset" the form data
    defaultValues: useMemo(() => {
      return initialData;
    }, [initialData]),
    mode: 'all',
    resolver: yupResolver(validationSchema),
  });

  const { control, handleSubmit, reset, getValues, trigger, formState } =
    methods;
  const { isValid, isDirty } = formState;

  //#region handlers
  /**
   * Sets default state for row data
   * Persists data uuid and name
   * @param {iListItemType} data Row data
   */
  const handleInitialDataLoad = (data: any) => {
    setInitialData(data);
    setIsLoaded(true);
  };

  /**
   * Children (form fields)
   * @constant
   * @type {JSX.Element}
   */
  const children = getFormFields(methods, {
    errors: formState.errors,
    isValid: formState.isValid,
  });

  const allFormValues = useWatch({ control });
  const validNumbers = useRef<Record<string, number | undefined>>({});
  const latestSave = useRef({ doAction, validationSchema });
  useLayoutEffect(() => {
    latestSave.current = { doAction, validationSchema };
    if (!shouldAutoSave) return;

    // Keep the last valid input even when several edits share one timer.
    const values = getValues();
    for (const [name, field] of Object.entries(validationSchema?.fields ?? {})) {
      if (
        field instanceof NumberSchema &&
        field.isValidSync(values[name], { strict: true })
      ) {
        validNumbers.current[name] = values[name];
      }
    }
  }, [allFormValues, doAction, getValues, shouldAutoSave, validationSchema]);

  const inFlight = useRef(new Set<Promise<void>>());
  const autoSave = useCallback(() => {
    const { doAction: action, validationSchema: schema } = latestSave.current;
    if (action) {
      const values = { ...getValues() };
      for (const [name, field] of Object.entries(schema?.fields ?? {})) {
        if (!(field instanceof NumberSchema)) continue;
        if (field.isValidSync(values[name], { strict: true })) continue;
        const fallback = validNumbers.current[name];
        if (!field.isValidSync(fallback, { strict: true })) {
          // A malformed initial draft may have no valid value to save yet.
          setIsSubmitting(false);
          return;
        }
        values[name] = fallback;
      }
      const save = action(values);
      if (save) {
        inFlight.current.add(save);
        const done = () => inFlight.current.delete(save);
        save.then(done, done);
      }
      // Callers may mutate the snapshot, so reset from the current inputs.
      reset(getValues(), { keepValues: true, keepErrors: true });
      setIsSubmitting(false);
    }
  }, [getValues, reset]);

  /**
   * Cancels the scheduled auto save
   * @returns {boolean} Whether an auto save was pending
   */
  const cancelPendingAutoSave = useCallback(() => {
    if (debouncer.current === undefined) {
      return false;
    }
    clearTimeout(debouncer.current);
    debouncer.current = undefined;
    return true;
  }, []);

  useLayoutEffect(() => {
    if (!shouldAutoSave) return;
    const unregister = registerAutoSave({
      flush: async () => {
        if (cancelPendingAutoSave()) autoSave();
        // A blur just before the editor's click may have started the save.
        await Promise.all(inFlight.current);
      },
      cancel: cancelPendingAutoSave,
    });
    return () => {
      // Only the editor knows whether the original target still exists.
      cancelPendingAutoSave();
      unregister();
    };
  }, [shouldAutoSave, autoSave, cancelPendingAutoSave]);

  /**
   * Saves a pending edit at once when focus leaves the form, so that the click
   * that moved the focus already sees the saved data
   */
  const handleBlur = (event: FocusEvent<HTMLElement>) => {
    if (
      !event.currentTarget.contains(event.relatedTarget) &&
      cancelPendingAutoSave()
    ) {
      autoSave();
    }
  };

  const hasSubmittedSuccessfully = useRef(false);

  const onSubmit = useCallback(
    async (data: any) => {
      //resets
      setSubmitError('');
      if (crudType === FormCrudType.view) {
        if (onClose) {
          onClose();
        }
      } else {
        setIsSubmitting(true);
        hasSubmittedSuccessfully.current = true;

        try {
          if (doAction) {
            await doAction(data);
          }

          if (successToasterMessage) {
            displayToaster({
              message: successToasterMessage,
              severity: 'success',
            });
          }
          if (onResponse) {
            onResponse(true, data, '');
          }

          // Instead of handleInitialDataLoad, just reset with current data
          // This keeps the form values visible but marks them as "clean"
          reset(data, { keepValues: true });

          setIsSubmitting(false);
        } catch (error: any) {
          let errorMessage = '';

          if (error instanceof AxiosError && error.response?.data?.message) {
            errorMessage = error.response.data.message;
          } else if (error.message) {
            errorMessage = error.message;
          } else if (failToasterMessage) {
            errorMessage = failToasterMessage;
          } else {
            errorMessage = JSON.stringify(error);
          }

          setSubmitError(errorMessage);

          if (failToasterMessage) {
            displayToaster({
              message: errorMessage,
              severity: 'error',
            });
          }

          if (onResponse) {
            onResponse(false, data, '');
          }

          setIsSubmitting(false);
        }
      }
    },
    [
      crudType,
      displayToaster,
      doAction,
      failToasterMessage,
      onClose,
      onResponse,
      successToasterMessage,
      reset,
    ],
  );

  const onSubmitInvalid = async (data: any) => {
    // placeholder
  };

  /**
   * Use Effect stores the form methods in context when form mounts
   */
  useEffect(() => {
    if (methods) {
      setFormMethods(methods);
    }
  }, [methods, setFormMethods]);

  /**
   * Use Effect
   * Resets form when data loads and triggers validation
   */
  useEffect(() => {
    if (initialData) {
      validNumbers.current = {};
      reset(initialData);
      setIsLoaded(true);
      // do an initial validation for edit mode only
      if (crudType === FormCrudType.edit || crudType === FormCrudType.design) {
        trigger();
      }
    }
  }, [crudType, initialData, reset, trigger]);

  /**
   * Use Effect
   * Sets form data & loading state when crud type is established
   * form data comes from bookmarks, API response, or cached data injected via props
   */
  useEffect(() => {
    // Only load initial data if we haven't successfully submitted yet
    if (dataCache && !hasSubmittedSuccessfully.current) {
      handleInitialDataLoad(dataCache);
    }
  }, [dataCache]);

  // REMOVED: The problematic useEffect that was resetting on isSubmitSuccessful

  /**
   * UE to handle auto save when ANY change is made in the form
   */
  useLayoutEffect(() => {
    if (!shouldAutoSave) return;
    cancelPendingAutoSave();
    if (!isDirty) return;
    if (autoSaveDebounceTime > 0) {
      debouncer.current = setTimeout(() => {
        debouncer.current = undefined;
        setIsSubmitting(true);
        autoSave();
      }, autoSaveDebounceTime);
    } else {
      setIsSubmitting(true);
      autoSave();
    }
  }, [
    isDirty,
    allFormValues,
    shouldAutoSave,
    autoSaveDebounceTime,
    autoSave,
    cancelPendingAutoSave,
  ]);

  return (
    <>
      {/* box so we can have vertical or horizontal stepper */}
      <Box
        className={className}
        sx={{
          display: 'flex',
          maxHeight: '100%', // so form will be correct height for scrolling when necessary
          overflow: 'hidden', // so only form will have scrollbar
          ...outerSx,
        }}
        {...outerStyle}
        onBlur={handleBlur}
      >
        {isLoaded && (
          <Form
            contextMenu={contextMenu}
            instructions={instructions}
            title={formTitle}
            subTitle=""
            titleEndChildren={titleEndChildren}
            formWidth={formWidth || undefined}
            sxProps={{ ...formSxProps }}
            showBorder={showPaper}
            showPaper={showPaper}
            // 8px below fixes top row getting clipped in Blueprint and VM Image forms
            formFields={
              <>
                <Grid
                  container
                  spacing={2}
                  sx={{ paddingTop: '8px', width: '100%' }}
                >
                  {children}
                  {showInternalError && submitError && (
                    <Alert
                      onClose={() => {
                        setSubmitError('');
                      }}
                      color="error"
                    >
                      {submitError}
                    </Alert>
                  )}
                </Grid>
              </>
            }
            formButtons={
              //test for additional buttons requires empty react element to wrap
              //eslint-disable-next-line react/jsx-no-useless-fragment

              <>
                {crudType !== FormCrudType.view && shouldDisplaySave ? (
                  <Stack direction="row" spacing={1}>
                    <ButtonModalCancelUi
                      id="cancel-button"
                      disabled={isSubmitting}
                      onClick={() => {
                        if (reset) {
                          reset(initialData);
                        }
                        if (onCancel) {
                          onCancel();
                        }
                      }}
                    >
                      Cancel
                    </ButtonModalCancelUi>
                    <ButtonLoadingUi
                      id="submit-button"
                      startIcon={<Check />}
                      disabled={
                        !isValid ||
                        isSubmitting ||
                        (shouldOverrideIsSubmitting && isOverrideSubmitting) ||
                        (shouldCheckIsDirty && !isDirty)
                      }
                      loading={
                        isSubmitting ||
                        (shouldOverrideIsSubmitting && isOverrideSubmitting)
                      }
                      loadingText={loadingButtonText}
                    >
                      {submitButtonText}
                    </ButtonLoadingUi>
                  </Stack>
                ) : (
                  <>
                    {(shouldAutoSave &&
                      shouldShowAutoSaveIndicator &&
                      !shouldDisplaySave &&
                      isSubmitting) ||
                      (shouldOverrideIsSubmitting && isOverrideSubmitting && (
                        <LoadingUi message={savingButtonText} />
                      ))}
                    {onClose && (
                      <ButtonModalMainUi
                        id="close-button"
                        startIcon={null}
                        type="button"
                        onClick={() => {
                          if (onClose) {
                            onClose();
                          }
                        }}
                      >
                        Close
                      </ButtonModalMainUi>
                    )}
                  </>
                )}
              </>
            }
            submitError={submitError}
            onSubmit={handleSubmit(onSubmit, onSubmitInvalid)}
            onCloseAlert={() => setSubmitError('')}
          />
        )}
        {/* {contextMenu} */}
      </Box>
    </>
  );
}
export default MiniForm;
