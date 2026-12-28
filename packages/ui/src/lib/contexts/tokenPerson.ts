/**
 * Tells whether two tokens belong to the same person. The result is only for
 * comparing and must not be stored or shown, because a token that names nobody
 * stands for itself. Another such token then counts as another person, which
 * hides the lists of the last one when in doubt. The signature is not checked,
 * so this grants nothing: the services decide what a token may do.
 */
export function personOf(token: string | undefined): string | undefined {
  if (!token) return undefined;
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { iss, sub }: { iss?: unknown; sub?: unknown } = JSON.parse(
      atob(part),
    );
    return typeof sub === 'string' && sub ? JSON.stringify([iss, sub]) : token;
  } catch {
    return token;
  }
}
