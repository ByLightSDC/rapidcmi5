/* eslint-disable @typescript-eslint/no-explicit-any */
/*
 Validation definitions
 https://www.npmjs.com/package/yup#api
 */

import { emailProblem } from '@rapid-cmi5/cmi5-build-common';
import * as yup from 'yup';
import { httpsUriRegex, metaDataLabelRegex } from './validationRegex';

import {
  DESCRIPTION_BASE,
  NAME_BASE,
  REQUIRED_ERROR,
  UUID_BASE,
} from './validationTypes';

// A value that is not text, such as null from a hand edited file, is reported
// as missing rather than with the schema library's type message.
export const REQUIRED_ENTRY = yup
  .string()
  .typeError(REQUIRED_ERROR)
  .required(REQUIRED_ERROR);

/** @constant
 * Verify entry is in the specified enum
 */
export const ENUM_GROUP = <T extends object>(
  enumObject: T,
  isRequired = true,
) => {
  if (isRequired) {
    return yup
      .mixed<T>()
      .required(REQUIRED_ERROR)
      .oneOf(
        Object.values(enumObject),
        'Please select a valid value from dropdown',
      );
  }
  return yup
    .mixed<T>()
    .oneOf(
      [null, '', ...Object.values(enumObject)],
      'Please select a valid value from dropdown',
    );
};

/** @constant
 * Optional Name Field
 */
export const NAME_GROUP_OPT = yup
  .string()
  .nullable()
  .max(NAME_BASE.maxCount, NAME_BASE.maxCountError)
  .matches(NAME_BASE.regex, {
    message: NAME_BASE.regexError,
    excludeEmptyString: true,
  })
  .trim(NAME_BASE.spacesError)
  .strict(true);

/** @constant
 * Optional Email Field. The spaces around it are dropped.
 */
export const EMAIL_GROUP_OPT = yup
  .string()
  .trim()
  .test('email', (value, { createError }) => {
    const message = emailProblem(value ?? '');
    return !message || createError({ message });
  });

/** @constant
 * Required Name Field
 */
export const NAME_GROUP = yup
  .string()
  .required(NAME_BASE.requiredError)
  .min(NAME_BASE.minCount, NAME_BASE.minCountError)
  .max(NAME_BASE.maxCount, NAME_BASE.maxCountError)
  .matches(NAME_BASE.regex, NAME_BASE.regexError)
  .trim(NAME_BASE.spacesError)
  .strict(true);

/** @constant
 * Required Name Field that must be unique (case-insensitive) among a sibling
 * list of existing names.
 *
 * The list of names to compare against is read from the sibling form field
 * named by `existingNamesField` (default `existingNames`). The comparison list
 * is threaded through the form data rather than baked into the schema.
 *
 * @param {string} [existingNamesField='existingNames'] Sibling field holding string[] of taken names
 * @param {string} [uniquenessError] Error message shown on a duplicate
 */
export const UNIQUE_NAME_GROUP = (
  existingNamesField = 'existingNames',
  uniquenessError = 'Name must be unique',
) =>
  NAME_GROUP.test('is-unique-name', uniquenessError, function (value) {
    const existingNames: string[] = this.parent[existingNamesField] ?? [];
    if (!value || existingNames.length === 0) {
      return true;
    }
    const normalized = value.trim().toLowerCase();
    return !existingNames.some(
      (name) => name?.trim().toLowerCase() === normalized,
    );
  });

/* Description Fields */
export const DESCRIPTION_GROUP_OPT = yup
  .string()
  .nullable()
  .max(DESCRIPTION_BASE.maxCount, DESCRIPTION_BASE.maxCountError)
  .matches(DESCRIPTION_BASE.regex, {
    message: DESCRIPTION_BASE.regexError,
    excludeEmptyString: true,
  })
  .trim(DESCRIPTION_BASE.spacesError)
  .strict(true);

export const DESCRIPTION_GROUP = yup
  .string()
  .required(DESCRIPTION_BASE.requiredError)
  .min(DESCRIPTION_BASE.minCount, DESCRIPTION_BASE.minCountError)
  .max(DESCRIPTION_BASE.maxCount, DESCRIPTION_BASE.maxCountError)
  .matches(DESCRIPTION_BASE.regex, DESCRIPTION_BASE.regexError)
  .trim(DESCRIPTION_BASE.spacesError)
  .strict(true);

/* URI Fields */
/**
 * Validates url AND that it starts with https://
 * @param {boolean} [isRequired = true] Whether field is required
 * @returns
 */
const startsWithHttps = (value: any) => {
  if (value && (value as string).startsWith('https://')) {
    return true;
  }
  return false;
};
export const STARTS_WITH_HTTPS_GROUP = (isRequired = true) => {
  return isRequired
    ? yup
        .string()
        .required(REQUIRED_ERROR)
        .matches(httpsUriRegex, 'Must start with https://')
        .strict(true)
    : // lazy allows us to check for empty string or nullable OR uuid
      yup.lazy((value) =>
        !value
          ? yup.string().nullable()
          : yup
              .string()
              .matches(httpsUriRegex, 'Must start with https://')
              .strict(true),
      );
};
/**
 * Validates url AND that it starts with https:// AND ends with .git
 * @param {boolean} [isRequired = true] Whether field is required
 * @returns
 */
const endsWithGit = (value: any) => {
  if (value && (value as string).endsWith('.git')) {
    return true;
  }
  return false;
};
export const GIT_URL_GROUP = (isRequired = true) => {
  return isRequired
    ? yup
        .string()
        .required(REQUIRED_ERROR)
        .url('Must be Valid URL starting with https:// and ending with .git')
        .test(
          'test-git-url',
          'Must be Valid URL starting with https:// and ending with .git',
          (value) => {
            return startsWithHttps(value) && endsWithGit(value);
          },
        )
        .strict(true)
    : // lazy allows us to check for empty string or nullable OR uuid
      yup.lazy((value) =>
        !value
          ? yup.string().nullable()
          : yup
              .string()
              .url(
                'Must be Valid URL starting with https:// and ending with .git',
              )
              .test(
                'test-git-url',
                'Must be Valid URL starting with https:// and ending with .git',
                (value) => {
                  return startsWithHttps(value) && endsWithGit(value);
                },
              )
              .strict(true),
      );
};

/* UUID Fields */
export const requiredUuid = (message: string) =>
  yup.string().required(message).uuid(UUID_BASE.regexError).strict(true);
export const UUID_GROUP = requiredUuid(UUID_BASE.requiredError);

/* Meta Label */
export const META_LABEL_GROUP = yup
  .string()
  .label('Entry')
  .matches(
    metaDataLabelRegex,
    ({ label }) =>
      `${label} must start and end with a letter or number, and may only contain letters, numbers, hyphens (-), underscores (_), and periods (.)`,
  );
