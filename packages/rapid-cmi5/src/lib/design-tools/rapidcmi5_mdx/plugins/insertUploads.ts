export interface MediaUpload {
  name: string;
  src: Promise<string>;
}

/**
 * Inserts the uploaded files in their order once every upload has ended. A
 * refused upload does not hold back the others, and one report names all that
 * were refused.
 */
export function insertUploads(
  uploads: MediaUpload[],
  insert: (src: string) => void,
  onError: (names: string) => void,
) {
  const report = (failed: MediaUpload[]) =>
    onError(failed.map(({ name }) => name).join(', '));

  Promise.allSettled(uploads.map(({ src }) => src))
    .then((results) => {
      const refused = uploads.filter(
        (_upload, index) => results[index].status === 'rejected',
      );
      if (refused.length > 0) report(refused);

      results.forEach((result) => {
        if (result.status === 'rejected' || !result.value) return;
        insert(result.value);
      });
    })
    .catch(() => report(uploads));
}
