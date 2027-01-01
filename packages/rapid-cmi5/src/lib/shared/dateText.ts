/** A date with its time, written the same way everywhere in the app. */
export const dateTimeText = (at: number | Date) =>
  new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** A date alone, in the same way. */
export const dateText = (at: number | Date) =>
  new Date(at).toLocaleDateString([], { dateStyle: 'medium' });
