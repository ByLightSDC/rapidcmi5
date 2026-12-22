/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable array-callback-return */

/**
 * Returns cloned payload with values populated from the source
 * @param {any} sourceData Values to pull from
 * @param {any} payloadTemplate Properties to model in payload
 * @return {any} Payload
 */
export const sanitizePayload = (sourceData: any, payloadTemplate: any): any => {
  const payload = { ...payloadTemplate };
  Object.keys(payload).map((key) => {
    if (Object.prototype.hasOwnProperty.call(sourceData, key)) {
      payload[key] = sourceData[key];
    }
  });
  return payload;
};

export interface LooseObject {
  [key: string]: any;
}

// remove any "empty" values so they won't be passed to api
export const removeEmptyValues = (values?: LooseObject) => {
  // recursively loop over entries - removing any empty ones
  const cleanObject = (object: any) => {
    Object.entries(object).forEach(([k, value]) => {
      if (value && typeof value === 'object') {
        cleanObject(value); // so that we remove any empty children - in case that makes this item empty as well
      }
      // now handle - empty object type OR individual field
      if (
        (value && typeof value === 'object' && !Object.keys(value).length) ||
        value === null ||
        value === undefined ||
        (value as any)?.length === 0 // any - to handle string or array
      ) {
        if (Array.isArray(object)) {
          const index = Number(k);
          object.splice(index, 1);
        } else {
          delete object[k];
        }
      }
    });
    return object;
  };

  if (values) {
    const newValues = { ...values };
    cleanObject(newValues);
    return newValues;
  }
  return {};
};
