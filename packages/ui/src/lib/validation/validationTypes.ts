import { emailRegex } from '@rapid-cmi5/cmi5-build-common';
import { descriptionRegex, nameRegex } from './validationRegex';

/*
 Validation TYPE definitions
 */
export const SPACES_ERROR = 'Leading and trailing spaces not allowed';
export const REQUIRED_ERROR = 'Field is required';
export const SPECIFY_AT_LEAST_ONE_ERROR = 'You must specify at least one';

// BASE VALIDATION TYPE CONFIG ______________________________________
export const NAME_BASE = (function () {
  const minCount = 0;
  const minCountError = `There is a minimal ${minCount} character limit`;
  const maxCount = 100;
  const maxCountError = `There is a ${maxCount} character limit`;
  const requiredError = REQUIRED_ERROR;
  const spacesError = SPACES_ERROR;
  const regex = nameRegex;
  const regexError = 'Only alpha-numeric characters are allowed for this field'; // needs help
  return {
    minCount,
    minCountError,
    maxCount,
    maxCountError,
    requiredError,
    spacesError,
    regex,
    regexError,
  };
})();

export const DESCRIPTION_BASE = (function () {
  const minCount = 0;
  const minCountError = `There is a minimal ${minCount} character limit`;
  const maxCount = 2048;
  const maxCountError = `There is a ${maxCount} character limit`;
  const requiredError = REQUIRED_ERROR;
  const spacesError = SPACES_ERROR;
  const regex = descriptionRegex;
  const regexError = 'Only alpha-numeric characters are allowed for this field'; // needs help
  return {
    minCount,
    minCountError,
    maxCount,
    maxCountError,
    requiredError,
    spacesError,
    regex,
    regexError,
  };
})();

export const EMAIL_BASE = (function () {
  const requiredError = REQUIRED_ERROR;
  const regex = emailRegex;
  const regexError = 'Must be a valid email address';
  return {
    requiredError,
    regex,
    regexError,
  };
})();

export const UUID_BASE = (function () {
  const requiredError = REQUIRED_ERROR;
  const regexError = 'Must be a valid UUID'; //  (5 alpha-numeric sections separated by a dash)
  return {
    requiredError,
    regexError,
  };
})();
