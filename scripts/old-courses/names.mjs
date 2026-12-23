/**
 * The names that the check for private content looks for, and how it finds
 * them in a text.
 */

// Accounts that many machines have, which name no person.
const serviceAccounts = new Set([
  'root',
  'admin',
  'administrator',
  'user',
  'runner',
  'node',
  'ec2-user',
  'vagrant',
]);

/**
 * The login of this computer, unless it names no person: a service account,
 * or the distribution itself, as the login `ubuntu` does on Ubuntu images.
 * The distribution is read from the text of /etc/os-release.
 */
export function personalLogin(login, osRelease = '') {
  const name = login.trim().toLowerCase();
  const distribution = new Set(
    [...osRelease.matchAll(/^(?:ID|ID_LIKE)=["']?([^"'\n]*)["']?$/gm)].flatMap(
      ([, value]) => value.toLowerCase().split(/\s+/).filter(Boolean),
    ),
  );
  if (!name || serviceAccounts.has(name) || distribution.has(name)) {
    return undefined;
  }
  return name;
}

/**
 * The names to look for: the people in the history of the repository, the
 * name of this computer and its login, unless that login names no person.
 */
export function privateNames({ people, host, login, osRelease }) {
  const personal = personalLogin(login, osRelease);
  return [...people, host, ...(personal ? [personal] : [])]
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name && !/^(github|noreply@github\.com)$/.test(name));
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Gives a test that says whether a text holds one of the names. A name of
 * three characters or fewer only counts as a whole word, so that it is not
 * found inside other words. A longer one counts anywhere.
 */
export function nameFinder(names) {
  const short = [];
  const long = [];
  for (const name of new Set(names.map((item) => item.trim().toLowerCase()))) {
    if (name) (name.length > 3 ? long : short).push(name);
  }
  const words = short.length
    ? new RegExp(
        `(?<![\\p{L}\\p{N}])(?:${short.map(escape).join('|')})(?![\\p{L}\\p{N}])`,
        'iu',
      )
    : undefined;
  return (text) => {
    const lower = text.toLowerCase();
    return long.some((name) => lower.includes(name)) || !!words?.test(text);
  };
}
