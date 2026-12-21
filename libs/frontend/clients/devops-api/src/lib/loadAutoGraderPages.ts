import type { AutoGrader, DeployedAutoGradersList200Response } from './api';

export class InvalidAutoGraderPageError extends Error {}

export async function loadAutoGraderPages(
  fetchPage: (
    offset: number,
    limit: number,
  ) => Promise<{ data: DeployedAutoGradersList200Response }>,
): Promise<AutoGrader[]> {
  const graders: AutoGrader[] = [];
  const seen = new Set<string>();
  const pageSize = 100;
  for (;;) {
    const { data: page } = await fetchPage(graders.length, pageSize);
    if (
      !Array.isArray(page?.data) ||
      (page.offset != null && page.offset !== graders.length)
    ) {
      throw new InvalidAutoGraderPageError('Invalid autograder catalog page');
    }
    for (const grader of page.data) {
      if (!grader.uuid || seen.has(grader.uuid))
        throw new InvalidAutoGraderPageError(
          'Invalid or repeated autograder UUID',
        );
      seen.add(grader.uuid);
      graders.push(grader);
    }
    if (page.totalCount != null) {
      if (graders.length === page.totalCount) return graders;
      if (!page.data.length || graders.length > page.totalCount)
        throw new InvalidAutoGraderPageError('Incomplete autograder catalog');
    } else if (page.data.length < (page.limit || pageSize)) {
      return graders;
    }
  }
}
