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
