type LabPage = {
  data?: { name?: string; uuid?: string }[];
  totalCount?: number;
  totalPages?: number;
  limit?: number;
  offset?: number;
};

export class LabLookupError extends Error {}

export const labNameHelp =
  'The lab name must match exactly, including capitals and spaces. Choose the lab again in the lesson.';

export async function findLab(
  name: string,
  lesson: string,
  readPage: (offset: number, limit: number) => Promise<LabPage>,
) {
  const limit = 25;
  const maxPages = 10_000;
  const seen = new Set<string>();
  const incomplete = () =>
    new LabLookupError(
      `Could not check all labs named "${name}" for lesson "${lesson}". Try again.`,
    );
  let offset = 0;
  let match: string | undefined;
  for (let page = 1; page <= maxPages; page++) {
    const result = await readPage(offset, limit);
    const labs = result.data ?? [];
    if (result.offset !== undefined && result.offset !== offset)
      throw incomplete();
    for (const lab of labs) {
      if (lab.uuid) {
        if (seen.has(lab.uuid)) throw incomplete();
        seen.add(lab.uuid);
      }
      if (lab.name !== name) continue;
      if (!lab.uuid) throw incomplete();
      if (match) {
        throw new LabLookupError(
          `More than one lab named "${name}" was found for lesson "${lesson}". Choose the lab again in the lesson.`,
        );
      }
      match = lab.uuid;
    }
    offset += labs.length;
    if (result.totalCount !== undefined) {
      if (offset >= result.totalCount) return match;
    } else if (result.totalPages !== undefined) {
      if (page >= result.totalPages) return match;
    } else {
      if (labs.length >= (result.limit ?? limit)) throw incomplete();
      return match;
    }
    if (!labs.length) throw incomplete();
  }
  throw incomplete();
}
