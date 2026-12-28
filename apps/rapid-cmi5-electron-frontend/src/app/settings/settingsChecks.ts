import {
  checkSignInSettings,
  readServerAddress,
  type Problems,
  type SSOConfig,
} from '@rapid-cmi5/cmi5-build-common';

export const emptySignIn: SSOConfig = {
  ssoEnabled: false,
  keycloakUrl: '',
  redirectUrl: '',
  rangeRestApiUrl: '',
  keycloakRealm: '',
  keycloakClientId: '',
  keycloakScope: '',
  quizBankApiUrl: '',
};

/** The names of the sign-in fields as the author sees them, in their order. */
export const signInLabels: Record<keyof SSOConfig, string> = {
  ssoEnabled: 'Enable SSO',
  keycloakUrl: 'Keycloak URL',
  redirectUrl: 'Redirect URL',
  rangeRestApiUrl: 'Range REST API URL',
  keycloakRealm: 'Realm',
  keycloakClientId: 'Client ID',
  keycloakScope: 'Scope',
  quizBankApiUrl: 'Quiz Bank API URL',
};

const isSignInField = (name: string): name is keyof SSOConfig =>
  Object.keys(signInLabels).includes(name);

const signInFields = Object.keys(signInLabels).filter(isSignInField);

/** A file of sign-in settings is far smaller than this. */
export const largestImport = 64 * 1024;

export type SignInImport =
  | {
      values: Partial<SSOConfig>;
      /** The names in the file that are not sign-in fields. */
      unknown: string[];
    }
  | { problem: string; fields: Problems<SSOConfig> };

/**
 * Reads a file of sign-in settings. One field that cannot be used refuses the
 * whole file, so that no mix of two settings is left in the form. An address
 * that is saved already is accepted as it is.
 */
export function readSignInFile(
  text: string,
  saved: SSOConfig | null,
): SignInImport {
  const refuse = (problem: string, fields: Problems<SSOConfig> = {}) => ({
    problem,
    fields,
  });
  if (text.length > largestImport) {
    return refuse('The file is too large for sign-in settings.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return refuse(
      `The file is not valid JSON. See line ${lineOfMistake(text)}.`,
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return refuse('The file must hold one JSON object with the settings.');
  }
  const names = Object.keys(parsed);
  const given = names.filter(isSignInField);
  if (!given.length) {
    return refuse('The file holds none of the sign-in settings.');
  }

  // An empty field is fine here and is asked for by Apply while SSO is on, so
  // the switch is left out of this check.
  const { ssoEnabled = false, ...fields } = { ...emptySignIn, ...parsed };
  const checked = checkSignInSettings({ ...fields, ssoEnabled: false }, saved);
  const problems = 'problems' in checked ? { ...checked.problems } : {};
  if (typeof ssoEnabled !== 'boolean') {
    problems.ssoEnabled = 'Must be true or false.';
  }
  const refused = signInFields.filter((name) => problems[name]);
  if (refused.length) {
    const reasons = refused.map(
      (name) => `${signInLabels[name]}: ${problems[name]}`,
    );
    return refuse(`Nothing was imported. ${reasons.join(' ')}`, problems);
  }
  const read: SSOConfig = {
    ...('value' in checked ? checked.value : emptySignIn),
    ssoEnabled: ssoEnabled === true,
  };
  return {
    values: Object.fromEntries(given.map((name) => [name, read[name]])),
    unknown: names.filter((name) => !isSignInField(name)),
  };
}

/**
 * The line where a text stops being JSON. The parser does not name the place of
 * every mistake, so this looks for the shortest start of the text that has one.
 * A start that only breaks off has none.
 */
export function lineOfMistake(text: string): number {
  const breaksOff = (length: number) => {
    try {
      JSON.parse(text.slice(0, length));
      return true;
    } catch (error) {
      const reason = String(error);
      const position = /in JSON at position (\d+)/.exec(reason)?.[1];
      return position
        ? Number(position) >= length
        : reason.includes('end of JSON');
    }
  };
  let sound = 0;
  let end = text.trimEnd().length + 1;
  while (end - sound > 1) {
    const middle = Math.floor((sound + end) / 2);
    if (breaksOff(middle)) sound = middle;
    else end = middle;
  }
  return text.slice(0, sound).split('\n').length;
}

export interface ChangedAddress {
  label: string;
  from: string;
  to: string;
}

/** Lists the addresses that an Apply would change. */
export function changedAddresses(
  next: SSOConfig,
  saved: SSOConfig,
): ChangedAddress[] {
  return signInFields
    .filter((name) => name.endsWith('Url') && next[name] !== saved[name])
    .map((name) => ({
      label: signInLabels[name],
      from: String(saved[name]),
      to: String(next[name]),
    }));
}

const liveAddress = 'DEVOPS_GQL_SUBSCRIPTIONS_URL';
const playerAddresses = [
  'DEVOPS_API_URL',
  'DEVOPS_GQL_URL',
  liveAddress,
  'KEYCLOAK_URL',
];
const playerTexts = ['KEYCLOAK_REALM', 'KEYCLOAK_CLIENT_ID', 'KEYCLOAK_SCOPE'];

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});

const locationsOf = (config: unknown): unknown[] => {
  const { locations } = fieldsOf(config);
  return Array.isArray(locations) ? locations : [];
};

/** Names each location, so that it is found again in another text wherever it is. */
function placesOf(config: unknown): string[] {
  const places: string[] = [];
  for (const { name, url } of locationsOf(config).map(fieldsOf)) {
    const place = `${name ?? 'no name'} (${url ?? 'no url'})`;
    let own = place;
    for (let n = 2; places.includes(own); n++) own = `${place}, ${n}`;
    places.push(own);
  }
  return places;
}

/**
 * What each location of a player configuration sets. The player keeps its own
 * value for a field that is left out or null, but it uses an empty one.
 */
function playerValuesOf(config: unknown): Map<string, string> {
  const found = new Map<string, string>();
  const places = placesOf(config);
  for (const [index, location] of locationsOf(config).entries()) {
    const values = fieldsOf(fieldsOf(location)['config']);
    for (const field of [...playerAddresses, ...playerTexts]) {
      const value = values[field] ?? undefined;
      if (value === undefined) continue;
      found.set(
        `${field} of ${places[index]}`,
        typeof value === 'string' ? value : JSON.stringify(value),
      );
    }
  }
  return found;
}

function playerAddressProblem(field: string, address: string) {
  if (/\s/.test(address)) return 'Remove spaces from the URL.';
  if (field !== liveAddress) {
    const read = readServerAddress(address);
    return 'problem' in read ? read.problem : undefined;
  }
  // The same rules hold for this address, which only has its own scheme.
  const read = /^wss?:/i.test(address)
    ? readServerAddress(address.replace(/^ws/i, 'http'))
    : { problem: 'Must start with https://' };
  return 'problem' in read
    ? read.problem.replace('https://', 'wss://')
    : undefined;
}

type Path = (string | number)[];

interface Fault {
  /** The url, the field and the value, by which a fault is found in another text. */
  key: string;
  path: Path;
  reason: string;
}

/** Lists what is wrong in a player configuration. Unknown fields are left alone. */
function playerFaultsOf(config: unknown): Fault[] {
  const list = ['locations'];
  if (!Array.isArray(fieldsOf(config)['locations'])) {
    const reason = 'The file must hold a list named "locations".';
    return [{ key: 'list', path: list, reason }];
  }
  const faults: Fault[] = [];
  const locations = locationsOf(config).map(fieldsOf);
  for (const [index, { name, url, config: values }] of locations.entries()) {
    const at = `Location ${index + 1}`;
    const add = (path: Path, value: unknown, reason: string) =>
      faults.push({
        key: JSON.stringify([url, path, value]),
        path: ['locations', index, ...path],
        reason: at + reason,
      });
    if (typeof name !== 'string' || !name) {
      add(['name'], name, ': "name" must be text.');
    }
    if (typeof url !== 'string') add(['url'], url, ': "url" must be text.');
    if (!isFields(values)) {
      add(['config'], values, ': "config" must be an object.');
      continue;
    }
    const theme = values['THEME'];
    if (theme != null && !isFields(theme)) {
      add(['config', 'THEME'], theme, ': "THEME" must be an object.');
    }
    for (const field of [...playerAddresses, ...playerTexts]) {
      const value = values[field] ?? '';
      const path = ['config', field];
      const isAddress = playerAddresses.includes(field);
      const limit = isAddress ? 2048 : 500;
      if (typeof value !== 'string') {
        add(path, value, `: "${field}" must be text.`);
      } else if (value.length > limit) {
        const most = `must have at most ${limit} characters.`;
        add(path, value, `: "${field}" ${most}`);
      } else if (isAddress && value) {
        const problem = playerAddressProblem(field, value);
        if (problem) add(path, value, `, "${field}": ${problem}`);
      }
    }
  }
  if (!locations.some(({ name }) => name === 'default')) {
    const reason = 'One location must have the name "default".';
    faults.push({ key: 'default', path: list, reason });
  }
  return faults;
}

/** The line of a value in a valid JSON text, or of what should hold the value. */
function lineOfValue(text: string, path: Path): number {
  const lines = new Map<string, number>();
  const at: Path = [];
  let line = 1;
  let isName = false;
  for (const [token] of text.matchAll(
    /\n|"(?:[^"\\]|\\.)*"|[[\]{},:]|[^\s[\]{},:"]+/g,
  )) {
    const last = at.length - 1;
    const place = at[last];
    if (token === '\n') line += 1;
    else if (token === ']' || token === '}') at.pop();
    else if (token === ':') isName = false;
    else if (token === ',') {
      isName = typeof place !== 'number';
      if (typeof place === 'number') at[last] = place + 1;
    } else if (isName) at[last] = JSON.parse(token);
    else {
      lines.set(JSON.stringify(at), line);
      if (token === '[') at.push(0);
      if (token === '{') at.push('');
      isName = token === '{';
    }
  }
  const found = lines.get(JSON.stringify(path));
  return found ?? (path.length ? lineOfValue(text, path.slice(0, -1)) : 1);
}

/**
 * Says what has to change before the text can be the configuration of the
 * player. What is wrong in the saved file already may stay as it is, because
 * the player may work with it, but only in the same field of a location with
 * the same url.
 */
export function playerConfigProblem(
  text: string,
  saved: unknown,
): string | undefined {
  const kept = new Set(playerFaultsOf(saved).map(({ key }) => key));
  const fault = playerFaultsOf(JSON.parse(text)).find(
    ({ key }) => !kept.has(key),
  );
  return fault && `${fault.reason} See line ${lineOfValue(text, fault.path)}.`;
}

/** The part of a list that is not the same in another one. */
function changedPart(list: string[], other: string[]): string {
  const shorter = Math.min(list.length, other.length);
  let start = 0;
  while (start < shorter && list[start] === other[start]) start++;
  let end = 0;
  while (end < shorter - start && list.at(-1 - end) === other.at(-1 - end)) {
    end++;
  }
  return list.slice(start, list.length - end).join(', ');
}

/** Lists what saving a player configuration would change about its addresses. */
export function changedPlayerAddresses(
  next: unknown,
  saved: unknown,
): ChangedAddress[] {
  const [placesBefore, placesAfter] = [placesOf(saved), placesOf(next)];
  const order = {
    label: 'Locations, the first that fits a server is used',
    from: changedPart(placesBefore, placesAfter),
    to: changedPart(placesAfter, placesBefore),
  };
  const before = playerValuesOf(saved);
  const after = playerValuesOf(next);
  const shown = (value?: string) =>
    value === '' ? 'empty (turned off)' : (value ?? '');
  const values = [...new Set([...before.keys(), ...after.keys()])]
    .filter((label) => before.get(label) !== after.get(label))
    .map((label) => ({
      label,
      from: shown(before.get(label)),
      to: shown(after.get(label)),
    }));
  return order.from || order.to ? [order, ...values] : values;
}

/** The reason of a failure, without the words that the desktop bridge puts first. */
export function reasonOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(
    /^Error invoking remote method '[^']*': (?:\w*Error: )?/,
    '',
  );
}
