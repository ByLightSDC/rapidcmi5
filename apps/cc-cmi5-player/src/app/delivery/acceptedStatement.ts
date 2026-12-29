import type { Statement } from '@xapi/xapi';

import { httpStatus } from '../utils/httpStatus';
import { isCompletedWrite } from './SaveLine';

/** An answer to a statement as the client of the player hands it over. */
interface StatementAnswer {
  /** The statement as the text that was sent. */
  config?: { data?: unknown };
  data?: unknown;
}

function readSentId(statement: unknown): string | undefined {
  if (typeof statement !== 'string') return undefined;
  const { id } = JSON.parse(statement) as { id?: unknown };
  return typeof id === 'string' ? id.toLowerCase() : undefined;
}

/**
 * Tells if the answer proves that the LMS has the statement. An LMS answers with
 * 200 and a list of the ids that it stored, and only one that read the statement
 * can name its new id. It answers with 204 when it has the statement already, for
 * example because the browser repeated the request. Every other answer, such as a
 * page to sign in or a 202, can come without the statement being stored.
 */
export function provesAcceptance(
  answer: unknown,
  baseAddress: string,
): boolean {
  if (httpStatus(answer) !== 200) return isCompletedWrite(answer, baseAddress);
  const { config, data } = answer as StatementAnswer;
  const sentId = readSentId(config?.data);
  return (
    !!sentId &&
    Array.isArray(data) &&
    data.some((id) => typeof id === 'string' && id.toLowerCase() === sentId)
  );
}

/**
 * Finds the statement in the answer to the question for its id. An LMS sends it
 * alone or in a list. Everything else, such as an empty list, a page or another
 * statement, does not show that the LMS has it.
 */
export function findStatement(
  data: unknown,
  id: string,
  verbId: string,
): Statement | undefined {
  const { statements } = (data ?? {}) as { statements?: unknown };
  const candidates: unknown[] = Array.isArray(statements) ? statements : [data];
  return (candidates as Array<Partial<Statement> | null | undefined>).find(
    (statement): statement is Statement =>
      typeof statement?.id === 'string' &&
      statement.id.toLowerCase() === id &&
      statement.verb?.id === verbId,
  );
}
