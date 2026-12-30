/** Browser module errors can include the whole request URL. */
export function isAppLoadError(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === 'ChunkLoadError' ||
      /Loading chunk .+ failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(
        error.message,
      ))
  );
}

export function appLoadProblem(error: unknown) {
  if (isAppLoadError(error)) {
    return "Part of the app couldn't load. Check your connection and try again. If this continues, save your changes and reload the app.";
  }
  return undefined;
}
