/** The activity name already appears in the header. Keep the stored title for editing and reporting. */
export function isDefaultActivityTitle(title: unknown, name: string) {
  return (
    typeof title === 'string' &&
    title.trim().toLowerCase() === name.toLowerCase()
  );
}
