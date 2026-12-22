/**
 * Formats number into decimal
 * Round to single decimal place
 * Minimum of 1k regardless of size
 * @param {number} val
 * @param {string} label
 * @returns {string}
 */
const formatDecimal = (val: number, label: string): string => {
  let format: string = '' + val;

  if (val % 1 !== 0) {
    format = val.toFixed(1);
  }

  if (format.startsWith('0.')) {
    format = format.substring(1);
  }
  if (format.endsWith('.0')) {
    format = format.substring(0, format.indexOf('.0'));
  }
  if (!format || format === '0') {
    format = '1';
  }
  return '' + format + label;
};

/**
 * Finds best fit for bytes
 * @param {number} size bytes to fit
 * @returns {string} formatted decimal
 */
export const getStorageFitBytes = (size: number): string => {
  const bytes = size;
  const kb = bytes / 1000;
  if (kb < 1000) {
    return formatDecimal(kb, 'k');
  }
  const mb = kb / 1000;
  if (mb < 1000) {
    return formatDecimal(mb, 'M');
  }
  const gb = mb / 1000;
  if (gb < 1000) {
    return formatDecimal(gb, 'G');
  }
  const tb = gb / 1000;
  if (tb < 1000) {
    return formatDecimal(tb, 'T');
  }
  const pb = tb / 1000;
  if (pb < 1000) {
    return formatDecimal(pb, 'P');
  }
  const eb = pb / 1000;
  return formatDecimal(eb, 'E');
};
