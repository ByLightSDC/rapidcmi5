// Rejects new hard-coded design values (colour, font, font size, spacing and
// radius) in product code, so that the theme tokens in
// packages/ui/src/lib/styles/theme/ stay the one place they are written.
//
// Usage: node scripts/check-design-values.mjs [--update] [--base <git ref>] [--root <dir>]
//
// Every finding a file's entry in scripts/design-values-baseline.json does not
// hold fails the run. --update rewrites the baseline to the current findings.
// --base also fails when the baseline holds an entry that the baseline at that
// ref does not, so the baseline can only shrink. Files matched by
// scripts/design-values-exceptions.json are not scanned.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import ts from 'typescript';

const BASELINE_PATH = 'scripts/design-values-baseline.json';
const EXCEPTIONS_PATH = 'scripts/design-values-exceptions.json';
const THEME_PATH = 'packages/ui/src/lib/styles/theme/';
const SCANNED_ROOTS = ['apps', 'packages'];

// Test code, browser test projects, static assets and generated clients are not
// product chrome, so they are not scanned.
const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  'e2e',
  'assets',
  'test',
  'tests',
  '__tests__',
]);
const SKIPPED_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const SCANNED_FILE = /\.(tsx?|css)$/;
const GENERATOR_MARKER = '.openapi-generator';

const COLOUR =
  /(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?)\([^()]*\)/gi;
const NUMBER = /(?<![\w.#-])-?(?:\d+(?:\.\d+)?|\.\d+)([a-z]+|%)?(?![\w.%])/gi;
const LENGTH_UNITS = new Set([
  'px',
  'rem',
  'em',
  'pt',
  'pc',
  'vh',
  'vw',
  'vmin',
  'vmax',
  'ch',
  'ex',
  'cm',
  'mm',
  'in',
]);
const ALLOWED_KEYWORDS = new Set([
  'inherit',
  'initial',
  'unset',
  'revert',
  'currentcolor',
  'transparent',
]);
const NAMED_COLOURS = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black ' +
    'blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse ' +
    'chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan ' +
    'darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta ' +
    'darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
    'darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
    'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite ' +
    'forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green ' +
    'greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender ' +
    'lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink ' +
    'lightsalmon lightseagreen lightskyblue lightslategray lightslategrey ' +
    'lightsteelblue lightyellow lime limegreen linen magenta maroon ' +
    'mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
    'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred ' +
    'midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive ' +
    'olivedrab orange orangered orchid palegoldenrod palegreen ' +
    'paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
    'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown ' +
    'salmon sandybrown seagreen seashell sienna silver skyblue slateblue ' +
    'slategray slategrey snow springgreen steelblue tan teal thistle tomato ' +
    'turquoise violet wheat white whitesmoke yellow yellowgreen'
  ).split(' '),
);

// Kinds of design property. A type scale property also rejects a bare number,
// while a spacing or radius property accepts one, because MUI multiplies it by
// the theme unit.
const FONT_FAMILY = 'font family';
const TYPE_SCALE = 'type scale';
const SPACING = 'spacing';

function camelCase(name) {
  return name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

function designKind(property) {
  const name = camelCase(property);
  if (name === 'fontFamily') return FONT_FAMILY;
  if (['fontSize', 'fontWeight', 'lineHeight'].includes(name)) {
    return TYPE_SCALE;
  }
  if (
    /^(padding|margin)/.test(name) ||
    /^[pm][trblxy]?$/.test(name) ||
    /^border\w*Radius$/.test(name) ||
    ['letterSpacing', 'gap', 'rowGap', 'columnGap'].includes(name)
  ) {
    return SPACING;
  }
  return null;
}

function isColourProperty(property) {
  const name = camelCase(property).toLowerCase();
  return (
    name.endsWith('color') || ['background', 'fill', 'stroke'].includes(name)
  );
}

// Blanks every var() call, its fallback included, so that values reached
// through a custom property never count. The length stays the same, which
// keeps match positions valid.
function maskVariables(text) {
  let masked = text;
  let start = masked.search(/\bvar\(/i);
  while (start !== -1) {
    let depth = 0;
    let end = start;
    for (; end < masked.length; end += 1) {
      if (masked[end] === '(') depth += 1;
      if (masked[end] === ')') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    masked =
      masked.slice(0, start) +
      ' '.repeat(Math.min(end, masked.length - 1) - start + 1) +
      masked.slice(end + 1);
    start = masked.search(/\bvar\(/i);
  }
  return masked;
}

function compact(value) {
  return value.replace(/\s+/g, ' ').trim();
}

// Returns true when a value of a design property holds a hard-coded literal.
function hasDesignLiteral(kind, value) {
  const masked = maskVariables(value);
  if (kind === FONT_FAMILY) {
    const rest = masked.replace(/[\s,]/g, '').toLowerCase();
    return rest !== '' && !ALLOWED_KEYWORDS.has(rest);
  }
  for (const match of masked.matchAll(NUMBER)) {
    const unit = (match[1] ?? '').toLowerCase();
    if (Number.parseFloat(match[0]) === 0 || unit === '%') continue;
    if (LENGTH_UNITS.has(unit)) return true;
    if (unit === '' && kind === TYPE_SCALE) return true;
  }
  return false;
}

// Finds the colours in a piece of text. The property is the CSS declaration
// the colour sits in when the text holds one, or else the given name.
function colourFindings(text, fallbackProperty) {
  const masked = maskVariables(text);
  const found = [];
  for (const match of masked.matchAll(COLOUR)) {
    const before = masked.slice(0, match.index);
    const declaration = /([-\w]+)\s*:[^;:{}]*$/.exec(
      before.slice(before.search(/[^;{}\n]*$/)),
    );
    found.push({
      offset: match.index,
      property: declaration ? declaration[1] : fallbackProperty,
      value: compact(match[0]),
    });
  }
  return found;
}

function propertyNameText(name, sourceFile) {
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) return name.text;
  if (ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return name.getText(sourceFile);
}

function lastName(expression, sourceFile) {
  const text = expression.getText(sourceFile);
  const names = text.match(/[\w$]+/g);
  return names ? names[names.length - 1] : 'value';
}

// Names the property, attribute, variable or call that a literal is the value
// of, looking through conditions, arrays and other wrapping expressions. A
// returned literal is named after its function.
function contextName(node, sourceFile) {
  let child = node;
  let current = node.parent;
  while (current) {
    if (ts.isReturnStatement(current)) {
      while (current && !ts.isFunctionLike(current)) current = current.parent;
      if (!current) return 'value';
    }
    if (ts.isFunctionDeclaration(current) || ts.isMethodDeclaration(current)) {
      return current.name
        ? propertyNameText(current.name, sourceFile)
        : 'value';
    }
    if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) {
      child = current;
      current = current.parent;
      continue;
    }
    if (
      (ts.isCallExpression(current) || ts.isNewExpression(current)) &&
      (ts.isArrowFunction(child) || ts.isFunctionExpression(child))
    ) {
      child = current;
      current = current.parent;
      continue;
    }
    if (ts.isPropertyAssignment(current)) {
      return propertyNameText(current.name, sourceFile);
    }
    if (ts.isJsxAttribute(current)) {
      return propertyNameText(current.name, sourceFile);
    }
    if (
      (ts.isVariableDeclaration(current) ||
        ts.isPropertyDeclaration(current) ||
        ts.isParameter(current)) &&
      ts.isIdentifier(current.name)
    ) {
      return current.name.text;
    }
    if (
      ts.isBinaryExpression(current) &&
      current.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      current.right === child
    ) {
      return lastName(current.left, sourceFile);
    }
    if (ts.isCallExpression(current) || ts.isNewExpression(current)) {
      return lastName(current.expression, sourceFile);
    }
    if (ts.isTaggedTemplateExpression(current)) {
      return lastName(current.tag, sourceFile);
    }
    const passesThrough =
      ts.isConditionalExpression(current) ||
      ts.isBinaryExpression(current) ||
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isTemplateExpression(current) ||
      ts.isTemplateSpan(current) ||
      ts.isArrayLiteralExpression(current) ||
      ts.isJsxExpression(current);
    if (!passesThrough) return 'value';
    child = current;
    current = current.parent;
  }
  return 'value';
}

// Collects the literal leaves of a property value through conditions,
// fallbacks, wrapping expressions and responsive values, which MUI writes as
// an array or as an object keyed by breakpoint.
function literalLeaves(node) {
  if (!node) return [];
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isJsxExpression(node)
  ) {
    return literalLeaves(node.expression);
  }
  if (ts.isConditionalExpression(node)) {
    return [...literalLeaves(node.whenTrue), ...literalLeaves(node.whenFalse)];
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.flatMap(literalLeaves);
  }
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.flatMap((property) =>
      ts.isPropertyAssignment(property)
        ? literalLeaves(property.initializer)
        : [],
    );
  }
  if (
    ts.isBinaryExpression(node) &&
    [
      ts.SyntaxKind.BarBarToken,
      ts.SyntaxKind.QuestionQuestionToken,
      ts.SyntaxKind.AmpersandAmpersandToken,
    ].includes(node.operatorToken.kind)
  ) {
    return [...literalLeaves(node.left), ...literalLeaves(node.right)];
  }
  if (
    ts.isStringLiteralLike(node) ||
    ts.isTemplateExpression(node) ||
    ts.isNumericLiteral(node) ||
    (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand))
  ) {
    return [node];
  }
  return [];
}

// Returns the text of a literal leaf. A template's substitutions become an
// empty ${} so that numbers in the code they hold never count.
function leafValue(leaf, sourceFile) {
  if (ts.isStringLiteralLike(leaf)) return leaf.text;
  if (ts.isTemplateExpression(leaf)) {
    return (
      leaf.head.text +
      leaf.templateSpans.map((span) => `\${}${span.literal.text}`).join('')
    );
  }
  return leaf.getText(sourceFile);
}

function designFindings(property, initializer, sourceFile) {
  const kind = designKind(property);
  if (!kind) return [];
  const found = [];
  for (const leaf of literalLeaves(initializer)) {
    const value = leafValue(leaf, sourceFile);
    const isNumber =
      !ts.isStringLiteralLike(leaf) && !ts.isTemplateExpression(leaf);
    const flagged = isNumber
      ? kind === TYPE_SCALE && Number.parseFloat(value) !== 0
      : hasDesignLiteral(kind, value);
    if (flagged) {
      found.push({
        position: leaf.getStart(sourceFile),
        property,
        value: compact(value),
      });
    }
  }
  return found;
}

function scanScript(path, text) {
  const sourceFile = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found = [];
  const lineOf = (position) =>
    sourceFile.getLineAndCharacterOfPosition(position).line + 1;

  const visit = (node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const start = node.getStart(sourceFile);
      const raw = node.getText(sourceFile);
      const context = contextName(node, sourceFile);
      for (const colour of colourFindings(raw, context)) {
        found.push({
          line: lineOf(start + colour.offset),
          property: colour.property,
          value: colour.value,
        });
      }
      if (
        ts.isStringLiteral(node) &&
        NAMED_COLOURS.has(node.text.trim().toLowerCase()) &&
        isColourProperty(context) &&
        isDirectValue(node)
      ) {
        found.push({
          line: lineOf(start),
          property: context,
          value: node.text,
        });
      }
    }

    let property = null;
    let initializer = null;
    if (ts.isPropertyAssignment(node)) {
      property = propertyNameText(node.name, sourceFile);
      initializer = node.initializer;
    } else if (ts.isJsxAttribute(node) && node.initializer) {
      property = propertyNameText(node.name, sourceFile);
      initializer = node.initializer;
    }
    if (property) {
      for (const design of designFindings(property, initializer, sourceFile)) {
        found.push({
          line: lineOf(design.position),
          property: design.property,
          value: design.value,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

// A named colour counts only as the whole value of a colour property, not as a
// word inside a longer expression such as a call argument.
function isDirectValue(node) {
  let current = node.parent;
  while (
    current &&
    (ts.isConditionalExpression(current) ||
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isJsxExpression(current) ||
      (ts.isBinaryExpression(current) &&
        current.operatorToken.kind !== ts.SyntaxKind.EqualsToken))
  ) {
    current = current.parent;
  }
  return (
    !!current &&
    (ts.isPropertyAssignment(current) || ts.isJsxAttribute(current))
  );
}

function scanStylesheet(path, text) {
  const found = [];
  const root = postcss.parse(text, { from: path });
  root.walkDecls((declaration) => {
    const line = declaration.source?.start?.line ?? 0;
    const property = declaration.prop;
    const value = declaration.value;
    for (const colour of colourFindings(value, property)) {
      found.push({ line, property, value: colour.value });
    }
    if (
      isColourProperty(property) &&
      NAMED_COLOURS.has(value.trim().toLowerCase())
    ) {
      found.push({ line, property, value: value.trim() });
    }
    const kind = designKind(property);
    if (kind && !property.startsWith('--') && hasDesignLiteral(kind, value)) {
      found.push({ line, property, value: compact(value) });
    }
  });
  return found;
}

function globToRegExp(glob) {
  let pattern = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === '*' && glob[index + 1] === '*') {
      const slash = glob[index + 2] === '/';
      pattern += slash ? '(?:.*/)?' : '.*';
      index += slash ? 2 : 1;
    } else if (char === '*') {
      pattern += '[^/]*';
    } else if (char === '?') {
      pattern += '[^/]';
    } else {
      pattern += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${pattern}$`);
}

function readJson(path, fallback) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
  return JSON.parse(text);
}

function readExceptions(root) {
  const exceptions = readJson(join(root, EXCEPTIONS_PATH), []);
  if (!Array.isArray(exceptions)) {
    throw new Error(`${EXCEPTIONS_PATH} must hold an array`);
  }
  return exceptions.map((exception) => {
    if (
      typeof exception?.path !== 'string' ||
      typeof exception?.reason !== 'string' ||
      exception.reason.trim() === ''
    ) {
      throw new Error(
        `${EXCEPTIONS_PATH}: each exception needs a path glob and a reason`,
      );
    }
    return globToRegExp(exception.path);
  });
}

function listFiles(root) {
  const files = [];
  const walk = (directory) => {
    const entries = readdirSync(join(root, directory), { withFileTypes: true });
    if (entries.some((entry) => entry.name === GENERATOR_MARKER)) return;
    for (const entry of entries) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory() && !SKIPPED_DIRECTORIES.has(entry.name)) {
        walk(path);
      } else if (
        entry.isFile() &&
        SCANNED_FILE.test(entry.name) &&
        !SKIPPED_FILE.test(entry.name)
      ) {
        files.push(path);
      }
    }
  };
  for (const scanned of SCANNED_ROOTS) {
    let projects;
    try {
      projects = readdirSync(join(root, scanned), { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    for (const project of projects) {
      if (!project.isDirectory() || project.name.endsWith('-e2e')) continue;
      const source = `${scanned}/${project.name}/src`;
      try {
        walk(source);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }
  return files.sort();
}

function scanRepository(root) {
  const exceptions = readExceptions(root);
  const findings = [];
  let fileCount = 0;
  for (const path of listFiles(root)) {
    if (exceptions.some((exception) => exception.test(path))) continue;
    fileCount += 1;
    const text = readFileSync(join(root, path), 'utf8');
    const found = path.endsWith('.css')
      ? scanStylesheet(path, text)
      : scanScript(path, text);
    for (const finding of found) findings.push({ path, ...finding });
  }
  return { findings, fileCount };
}

function entryOf(finding) {
  return `${finding.property}=${finding.value}`;
}

// Turns findings into the baseline form: each file maps its sorted entries to
// how often they occur.
function toBaseline(findings) {
  const counts = new Map();
  for (const finding of findings) {
    const entries = counts.get(finding.path) ?? new Map();
    entries.set(entryOf(finding), (entries.get(entryOf(finding)) ?? 0) + 1);
    counts.set(finding.path, entries);
  }
  const baseline = {};
  for (const path of [...counts.keys()].sort()) {
    const entries = counts.get(path);
    baseline[path] = {};
    for (const entry of [...entries.keys()].sort()) {
      baseline[path][entry] = entries.get(entry);
    }
  }
  return baseline;
}

function advice(property) {
  const where = `see ${THEME_PATH}`;
  if (designKind(property)) {
    return `use a theme value (theme.typography.*, theme.spacing(), theme.shape.*) in MUI or var(--rc-*) in CSS; ${where}`;
  }
  return `use a theme role (theme.palette.*) in MUI or var(--rc-*) in CSS; ${where}`;
}

function newFindings(findings, baseline) {
  const current = toBaseline(findings);
  const failing = [];
  for (const finding of findings) {
    const entry = entryOf(finding);
    const allowed = baseline[finding.path]?.[entry] ?? 0;
    const count = current[finding.path][entry];
    if (count > allowed) {
      const note =
        allowed > 0
          ? ` (${count} in this file, the baseline holds ${allowed})`
          : '';
      failing.push(
        `${finding.path}:${finding.line}  ${finding.value} in ${finding.property}: ${advice(finding.property)}${note}`,
      );
    }
  }
  return failing;
}

function staleEntryCount(findings, baseline) {
  const current = toBaseline(findings);
  let stale = 0;
  for (const [path, entries] of Object.entries(baseline)) {
    for (const [entry, count] of Object.entries(entries)) {
      stale += Math.max(0, count - (current[path]?.[entry] ?? 0));
    }
  }
  return stale;
}

function readBaselineAt(root, ref) {
  try {
    execFileSync(
      'git',
      ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
      {
        cwd: root,
        stdio: ['ignore', 'ignore', 'pipe'],
      },
    );
  } catch {
    throw new Error(`git cannot resolve ${ref}`);
  }
  try {
    return JSON.parse(
      execFileSync('git', ['show', `${ref}:${BASELINE_PATH}`], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 64 * 1024 * 1024,
      }),
    );
  } catch {
    return null;
  }
}

function grownEntries(baseline, baseBaseline, ref) {
  const grown = [];
  for (const [path, entries] of Object.entries(baseline)) {
    for (const [entry, count] of Object.entries(entries)) {
      const allowed = baseBaseline[path]?.[entry] ?? 0;
      if (count > allowed) {
        grown.push(
          `${BASELINE_PATH}  ${path} ${entry}: count ${count} here, ${allowed} at ${ref}; the baseline may only shrink`,
        );
      }
    }
  }
  return grown;
}

function parseArguments(argv) {
  const options = { update: false, base: null, root: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--update') {
      options.update = true;
    } else if (argument === '--base' || argument === '--root') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`${argument} needs a value`);
      }
      options[argument.slice(2)] = value;
      index += 1;
    } else {
      throw new Error(`unknown argument ${argument}`);
    }
  }
  return options;
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const root = options.root
    ? resolve(options.root)
    : join(dirname(fileURLToPath(import.meta.url)), '..');
  const started = performance.now();
  const { findings, fileCount } = scanRepository(root);
  const baselineFile = join(root, BASELINE_PATH);
  const failures = [];

  let baseline;
  if (options.update) {
    baseline = toBaseline(findings);
    writeFileSync(baselineFile, `${JSON.stringify(baseline, null, 2)}\n`);
    console.log(`Wrote ${findings.length} findings to ${BASELINE_PATH}.`);
  } else {
    baseline = readJson(baselineFile, {});
    failures.push(...newFindings(findings, baseline));
    const stale = staleEntryCount(findings, baseline);
    if (stale > 0) {
      console.log(
        `Baseline entries no longer found: ${stale}. Run node scripts/check-design-values.mjs --update to shrink the baseline.`,
      );
    }
  }

  if (options.base) {
    const baseBaseline = readBaselineAt(root, options.base);
    if (baseBaseline === null) {
      console.log(
        `${options.base} has no ${BASELINE_PATH}, so the shrink check is skipped.`,
      );
    } else {
      failures.push(...grownEntries(baseline, baseBaseline, options.base));
    }
  }

  for (const failure of failures) console.log(failure);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(
    `Checked ${fileCount} files in ${seconds} s. New hard-coded design values: ${failures.length}.`,
  );
  return failures.length > 0 ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`check-design-values: ${error.message}`);
  process.exitCode = 2;
}
