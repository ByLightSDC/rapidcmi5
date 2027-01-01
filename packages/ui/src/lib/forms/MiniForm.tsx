/* eslint-disable react/jsx-no-useless-fragment */
import { yupResolver } from '@hookform/resolvers/yup';
import Grid from '@mui/material/Grid2';
import { Alert, Box, Stack, SxProps } from '@mui/material';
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
import {
  type FieldValues,
  useForm,
  UseFormReturn,
  useWatch,
} from 'react-hook-form';

import { AxiosError } from 'axios';
import { isEqual } from 'lodash';
import { LoadingUi } from '../indicators/Loading';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
} from '../inputs/buttons/buttonsmodal';
import { FormStateType } from '../types/form';
import { FormControlUIContext } from './FormControlUIContext';
import Form from './Form';
import { DropQuestion } from '../modals/DropQuestion';
import {
  FieldCaptureContext,
  FieldEditContext,
  FieldConnection,
  registerAutoSave,
} from './autoSave';
import { FormCrudType } from '../redux/utils/types';
import { useToaster } from '../utility/useToaster';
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
  activity?: boolean;
  autoSaveDebounceTime?: number;
  className?: string;
  contextMenu?: JSX.Element;
  crudType?: FormCrudType;
  dataCache?: any;
  doAction?: (data: any) => Promise<void> | void;
  discardMessage?: (data: FieldValues) => string | undefined;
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
  activity = false,
  autoSaveDebounceTime = 500,
  className,
  contextMenu,
  crudType = FormCrudType.edit,
  dataCache,
  doAction,
  discardMessage,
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
  const field = useContext(FieldCaptureContext);
  const onFieldEdit = useContext(FieldEditContext);
  const [submitError, setSubmitError] = useState<string | JSX.Element>('');
  const [isLoaded, setIsLoaded] = useState(false);
  const displayToaster = useToaster();
  const [question, setQuestion] = useState<string>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const debouncer = useRef<NodeJS.Timeout | 'blur'>();
  const commitOn = useRef<'change' | 'blur'>();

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
    mode: crudType === FormCrudType.create ? 'onTouched' : 'all',
    resolver: yupResolver(validationSchema),
  });

  const { control, handleSubmit, reset, getValues, trigger, formState } =
    methods;
  const { isValid, isDirty, touchedFields, errors, isSubmitted } = formState;
  const [checked, setChecked] = useState(false);
  const showAllErrors = !activity || checked || isSubmitted;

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
    showAllErrors,
    errors: showAllErrors
      ? errors
      : Object.fromEntries(
          Object.entries(errors).filter(([name]) => {
            if (touchedFields[name]) return true;
            const stored = initialData?.[name];
            return (
              stored === getValues(name) &&
              (typeof stored === 'number' ||
                (typeof stored === 'string' && stored.trim() !== ''))
            );
          }),
        ),
    isValid: formState.isValid,
  });

  const allFormValues = useWatch({ control });
  const latestAction = useRef(doAction);
  useLayoutEffect(() => {
    latestAction.current = doAction;
  }, [doAction]);

  const latestData = useRef(dataCache);
  useLayoutEffect(() => {
    latestData.current = dataCache;
  }, [dataCache]);
  // The data from before the last auto save, until the form is clean again.
  const dataBeforeSave = useRef<{ data: unknown }>();

  /** Returns the reason the author sees for a failed save. */
  const describeSubmitError = useCallback(
    (error: unknown) => {
      const serverMessage =
        error instanceof AxiosError && error.response?.data?.message;
      const message =
        error && typeof error === 'object' && 'message' in error
          ? error.message
          : undefined;
      let errorMessage =
        (typeof serverMessage === 'string' && serverMessage) ||
        (typeof message === 'string' && message) ||
        failToasterMessage;
      if (!errorMessage) {
        try {
          errorMessage = JSON.stringify(error) || 'Save failed';
        } catch {
          errorMessage = 'Save failed';
        }
      }
      return errorMessage;
    },
    [failToasterMessage],
  );

  const reportSubmitError = useCallback(
    (error: unknown) => {
      const errorMessage = describeSubmitError(error);
      setSubmitError(errorMessage);
      if (failToasterMessage) {
        displayToaster({ message: errorMessage, severity: 'error' });
      }
    },
    [describeSubmitError, displayToaster, failToasterMessage],
  );

  const inFlight = useRef(new Set<Promise<void>>());
  const currentSave = useRef<Promise<void>>();
  const connection = useRef<FieldConnection>();
  const autoSave = useCallback(() => {
    const action = latestAction.current;
    if (!action) return;

    const before = { data: latestData.current };
    dataBeforeSave.current = undefined;
    const markSaved = () => {
      dataBeforeSave.current = before;
      // Callers may mutate the snapshot, so reset from the current inputs.
      reset(getValues(), {
        keepValues: true,
        keepErrors: true,
        keepTouched: activity,
      });
    };
    setSubmitError('');
    let save: Promise<void> | void;
    try {
      save = action(getValues());
    } catch (error) {
      // A flush must observe a thrown error just like a rejected save.
      save = Promise.reject(error);
    }
    setIsSubmitting(false);
    if (!save) {
      markSaved();
      connection.current?.written();
      return;
    }

    currentSave.current = save;
    inFlight.current.add(save);
    const finish = (applyResult: () => void) => {
      inFlight.current.delete(save);
      if (currentSave.current !== save) return;
      currentSave.current = undefined;
      applyResult();
    };
    save.then(
      () => finish(markSaved),
      (error: unknown) => finish(() => reportSubmitError(error)),
    );
  }, [activity, getValues, reset, reportSubmitError]);

  /**
   * Cancels the scheduled auto save
   * @returns {boolean} Whether an auto save was pending
   */
  const cancelPendingAutoSave = useCallback(() => {
    if (debouncer.current === undefined) {
      return false;
    }
    if (debouncer.current !== 'blur') clearTimeout(debouncer.current);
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
      showErrors: activity
        ? () => {
            setChecked(true);
            trigger().catch(reportSubmitError);
          }
        : undefined,
      cancel: cancelPendingAutoSave,
    });
    return () => {
      // Only the editor knows whether the original target still exists.
      currentSave.current = undefined;
      cancelPendingAutoSave();
      unregister();
    };
  }, [
    shouldAutoSave,
    autoSave,
    cancelPendingAutoSave,
    activity,
    trigger,
    reportSubmitError,
  ]);

  /**
   * Saves the pending edit at once for a capture of the block's field and
   * settles when the newest save is done. A failed save is tried again, so
   * that a capture also retries it.
   */
  const settleAutoSave = useCallback(
    async (signal: AbortSignal) => {
      if (cancelPendingAutoSave() || !currentSave.current) autoSave();
      const save = currentSave.current;
      // A capture that gave up leaves the form as it is, so a late result of
      // this save must not mark it saved or show an error.
      const abandon = () => {
        if (save && currentSave.current === save) {
          currentSave.current = undefined;
        }
      };
      signal.addEventListener('abort', abandon);
      try {
        // An older save started by blur may still end after the newest one.
        await Promise.allSettled(inFlight.current);
        if (!save) return;
        try {
          await save;
        } catch (error) {
          throw new Error(describeSubmitError(error));
        }
      } finally {
        signal.removeEventListener('abort', abandon);
      }
    },
    [autoSave, cancelPendingAutoSave, describeSubmitError],
  );
  const latestSettle = useRef(settleAutoSave);
  useLayoutEffect(() => {
    latestSettle.current = settleAutoSave;
  }, [settleAutoSave]);

  /**
   * Connects an autosaved form to the field of the block around it. The
   * connection lasts as long as the form, so that its draft stays its own.
   */
  // Set once this form published a draft, because another form may own it.
  const hasPublished = useRef(false);
  useLayoutEffect(() => {
    if (!shouldAutoSave || !field) return;
    const connected = field.connect((signal) => latestSettle.current(signal));
    connection.current = connected;
    return () => {
      connection.current = undefined;
      connected.disconnect();
    };
  }, [field, shouldAutoSave]);

  /**
   * Saves a pending edit at once when focus leaves the form, so that the click
   * that moved the focus already sees the saved data
   */
  const handleBlur = (event: FocusEvent<HTMLElement>) => {
    if (
      (debouncer.current === 'blur' ||
        !event.currentTarget.contains(event.relatedTarget)) &&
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
        } catch (error) {
          reportSubmitError(error);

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
      reportSubmitError,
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

  // The effects below read this from a ref, because a save that clears the
  // edits must not run them again and put the data from before it back.
  const hasEdits = useRef(false);
  useLayoutEffect(() => {
    hasEdits.current = isDirty;
  }, [isDirty]);

  /**
   * Resets form when data loads and triggers validation
   * Edits that are not saved yet stay as the author typed them
   */
  const takeInitialData = useCallback(() => {
    if (initialData && !hasEdits.current) {
      reset(initialData, { keepTouched: activity });
      // The block refused a value that the new data replaces, so that value
      // must not keep the slide unsaved.
      if (hasPublished.current && field?.pendingDraft()) {
        connection.current?.change(getValues());
        connection.current?.clean();
      }
      setIsLoaded(true);
      // do an initial validation for edit mode only
      if (crudType === FormCrudType.edit || crudType === FormCrudType.design) {
        trigger();
      }
    }
  }, [activity, crudType, field, getValues, initialData, reset, trigger]);

  /**
   * Takes later data before the browser can handle another key. A reset
   * ignores typing until the next render, and an effect that runs later does
   * not know of a letter typed since the last one, so either would lose it.
   */
  const hasLoaded = useRef(false);
  const formElement = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = formElement.current;
    if (!activity || !element) return;
    // The slide acts on keys while the focus is in this form. Enter splits a
    // paragraph, also from a button. The slide listens on an element around
    // the form, below React, and it leaves Tab to the browser there.
    const keepKey = (event: KeyboardEvent) => {
      const { target, key } = event;
      if (!(target instanceof HTMLElement)) return;
      const isShortcut = event.ctrlKey || event.metaKey;
      // The slide does Undo and Redo for the form. It ignores characters, and
      // the number field checks them.
      if (isShortcut ? /^[yz]$/i.test(key) : key.length === 1) return;
      if (key === 'Tab') return;
      const isSelect = target.getAttribute('role') === 'combobox';
      // The arrows open a select and do nothing in the slide.
      if (isSelect && !isShortcut && /^Arrow(Up|Down)$/.test(key)) return;
      const isText =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement;
      // Escape closes the tooltip of a button, which listens on the page.
      if (key === 'Escape' && !isText) return;
      event.stopPropagation();
      if (key !== 'Enter') return;
      // Enter in a line of text would submit the form.
      if (
        target instanceof HTMLInputElement ||
        (target instanceof HTMLTextAreaElement && target.name === 'title')
      )
        event.preventDefault();
      if (isSelect) {
        // Space opens a select as Enter does, and the slide ignores it.
        event.preventDefault();
        target.dispatchEvent(
          new KeyboardEvent('keydown', { key: ' ', bubbles: true }),
        );
      }
    };
    element.addEventListener('keydown', keepKey);
    return () => element.removeEventListener('keydown', keepKey);
  }, [activity]);

  useLayoutEffect(() => {
    if (!hasLoaded.current) return;
    const focused = document.activeElement;
    takeInitialData();
    if (
      !(
        focused instanceof HTMLInputElement ||
        focused instanceof HTMLTextAreaElement
      ) ||
      !focused.name ||
      !formElement.current?.contains(focused)
    ) {
      return;
    }
    const { name, selectionStart: caret } = focused;
    // New data replaces the rows of a list, and with them the field that has
    // the cursor. It is put back once the new rows are there, because the author
    // could not press Undo again without it.
    queueMicrotask(() => {
      if (focused.isConnected || document.activeElement !== document.body) {
        return;
      }
      const target = Array.from(
        formElement.current?.querySelectorAll<
          HTMLInputElement | HTMLTextAreaElement
        >('input, textarea') ?? [],
      ).find((element) => element.name === name);
      target?.focus({ preventScroll: true });
      if (caret !== null) target?.setSelectionRange(caret, caret);
    });
  }, [takeInitialData]);

  /**
   * Use Effect
   * Takes the first data once the effects of the new fields have run, because
   * they must not change what the form was given
   */
  useEffect(() => {
    if (!initialData || hasLoaded.current) return;
    hasLoaded.current = true;
    takeInitialData();
  }, [initialData, takeInitialData]);

  /**
   * Use Effect
   * Sets form data & loading state when crud type is established
   * form data comes from bookmarks, API response, or cached data injected via props
   */
  useEffect(() => {
    // Only load initial data if we haven't successfully submitted yet
    // and the form has no edits that it would replace
    if (dataCache && !hasSubmittedSuccessfully.current && !hasEdits.current) {
      handleInitialDataLoad(dataCache);
    }
  }, [dataCache]);

  /**
   * Use Effect
   * Takes the data that arrived while an auto save ran, once its edits are saved
   * The effect above skips that data when it arrives before the form is clean
   */
  useEffect(() => {
    if (isDirty || !dataBeforeSave.current) return;
    const { data } = dataBeforeSave.current;
    dataBeforeSave.current = undefined;
    // A copy of the data from before the save would undo what was just saved.
    if (
      dataCache &&
      !hasSubmittedSuccessfully.current &&
      !isEqual(dataCache, data)
    ) {
      handleInitialDataLoad(dataCache);
    }
  }, [dataCache, isDirty]);

  // REMOVED: The problematic useEffect that was resetting on isSubmitSuccessful

  /**
   * UE to handle auto save when ANY change is made in the form
   */
  useLayoutEffect(() => {
    if (!shouldAutoSave) return;
    // A previous save cannot confirm or reject the newly edited values.
    currentSave.current = undefined;
    const wasPending = cancelPendingAutoSave();
    if (!isDirty) {
      // The author took the change back before it was saved, so the draft has
      // to give way to the values that the form shows again.
      if (wasPending && connection.current) {
        connection.current.change(getValues());
        onFieldEdit?.();
      }
      connection.current?.clean();
      return;
    }
    // The block sees the raw values at once, before validation or the timer.
    connection.current?.change(getValues());
    hasPublished.current = true;
    if (commitOn.current === 'blur') {
      debouncer.current = 'blur';
      if (!wasPending) onFieldEdit?.();
    } else if (autoSaveDebounceTime > 0 && commitOn.current !== 'change') {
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
    getValues,
    onFieldEdit,
  ]);

  const cancel = () => {
    setQuestion(undefined);
    reset(initialData);
    onCancel?.();
  };

  const submitting =
    isSubmitting || (shouldOverrideIsSubmitting && isOverrideSubmitting);
  return (
    // A form opened from inside this one, such as a dialog, belongs to no block.
    <FieldCaptureContext.Provider value={undefined}>
      {/* box so we can have vertical or horizontal stepper */}
      <Box
        ref={formElement}
        className={className}
        sx={{
          display: 'flex',
          maxHeight: '100%', // so form will be correct height for scrolling when necessary
          overflow: 'hidden', // so only form will have scrollbar
          ...outerSx,
        }}
        {...outerStyle}
        onFocusCapture={({ target, currentTarget }) => {
          // The pane hosts fields through a portal. A select can also open a menu of its own.
          if (target.closest('[data-commit-fields]')) {
            commitOn.current = target.matches(
              'input:not([type=checkbox], [type=radio], [type=range]),textarea',
            )
              ? 'blur'
              : 'change';
          } else if (currentTarget.contains(target)) {
            commitOn.current = undefined;
          }
        }}
        onKeyDownCapture={(event) => {
          if (
            event.key === 'Enter' &&
            !event.nativeEvent.isComposing &&
            debouncer.current === 'blur'
          ) {
            event.preventDefault();
            cancelPendingAutoSave();
            autoSave();
          }
        }}
        onBlur={handleBlur}
      >
        {isLoaded && activity && (
          <Box
            component="form"
            data-testid="form"
            onSubmit={handleSubmit(onSubmit, onSubmitInvalid)}
            sx={{
              ...formSxProps,
              width: '100%',
              minWidth: 0,
              padding: 0,
              border: 0,
              backgroundColor: 'transparent',
              boxShadow: 'none',
            }}
          >
            {children}
            {submitError && (
              <Alert severity="error" onClose={() => setSubmitError('')}>
                {submitError}
              </Alert>
            )}
          </Box>
        )}
        {isLoaded && !activity && (
          <Form
            noValidate={crudType === FormCrudType.create}
            contextMenu={contextMenu}
            instructions={instructions}
            title={formTitle}
            subTitle=""
            titleEndChildren={titleEndChildren}
            formWidth={formWidth || undefined}
            sxProps={{ ...formSxProps }}
            showBorder={showPaper}
            showPaper={showPaper}
            formFields={
              <>
                <Grid
                  container
                  spacing={2}
                  sx={{ paddingTop: 'var(--rc-gap)', width: '100%' }}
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
                      data-dialog-cancel={onCancel ? true : undefined}
                      data-testid="cancel-button"
                      disabled={submitting}
                      onClick={() => {
                        const message = discardMessage?.(getValues());
                        if (message) setQuestion(message);
                        else cancel();
                      }}
                    >
                      Cancel
                    </ButtonModalCancelUi>
                    <ButtonModalMainUi
                      data-testid="submit-button"
                      type="submit"
                      disabled={
                        (!isValid &&
                          (crudType !== FormCrudType.create ||
                            Object.keys(formState.errors).length > 0)) ||
                        submitting ||
                        (shouldCheckIsDirty && !isDirty)
                      }
                      loading={submitting}
                      loadingPosition="start"
                    >
                      {submitting ? loadingButtonText : submitButtonText}
                    </ButtonModalMainUi>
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
                        data-dialog-cancel="close"
                        disabled={submitting}
                        data-testid="close-button"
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
      </Box>
      {question && (
        <DropQuestion
          message={question}
          onCancel={() => setQuestion(undefined)}
          onConfirm={cancel}
        />
      )}
    </FieldCaptureContext.Provider>
  );
}
export default MiniForm;
