/**
 * @typedef { object} FormStateType
 * @property {any} errors React hook form errors
 * @property {boolean} isValid whether form fields are valid
 */
export type FormStateType = {
  showAllErrors?: boolean;
  errors: any;
  isValid: boolean;
};
