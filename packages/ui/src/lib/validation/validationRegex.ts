/** REGEX Patterns to use for validations */

export const metaDataLabelRegex =
  /^(([a-zA-z0-9][-a-zA-z0-9_.]*)?[a-za-z0-9])?$/;

export const descriptionRegex = /^[0-9a-zA-Z\s_\-\W']*$/;
export const emailRegex =
  /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;
export const nameRegex = /^[0-9a-z A-Z_\-'\W][^\n\r\t]*$/;

export const httpsUriRegex = /^https:\/\/[a-zA-Z0-9/._-]+$/;
