/** Gives every line end the form that the source view uses. */
export const withLineFeeds = (text: string) => text.replace(/\r\n?/g, '\n');
