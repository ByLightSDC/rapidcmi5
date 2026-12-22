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
  /(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^()]*\)/gi;
const NUMBER = /(?<![\w.#-])-?(?:\d+(?:\.\d+)?|\.\d+)([a-z]+|%)?(?![\w.%])/gi;
const COLOUR_WORD = /(?<![\w.#§-])[a-z]+(?![\w.(§-])/gi;
// Every CSS unit that is not a length. Any other unit counts as a length, so
// new length units such as dvh are covered without a list to keep current.
const OTHER_UNITS = new Set([
  's',
  'ms',
  'deg',
  'rad',
  'grad',
  'turn',
  'hz',
  'khz',
  'dpi',
  'dpcm',
  'dppx',
  'x',
  'fr',
]);
const WEIGHT_KEYWORDS = /\b(?:bold|bolder|lighter)\b/;
const ALLOWED_KEYWORDS = new Set([
  'inherit',
  'initial',
  'unset',
  'revert',
  'currentcolor',
  'transparent',
]);
// The font shorthand may name a system font instead of setting its parts.
const SYSTEM_FONTS = new Set([
  'caption',
  'icon',
  'menu',
  'message-box',
  'small-caption',
  'status-bar',
]);
const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;
const BREAKPOINT = /^(?:xs|sm|md|lg|xl)$/;
// The weight keys MUI looks up in theme.typography, as fontWeightBold and so
// on, where it resolves theme keys.
const THEME_WEIGHTS = new Set(['light', 'regular', 'medium', 'bold']);
// Stands for each character of a template substitution, so that positions
// stay valid and a substitution never reads as a value.
const PLACEHOLDER = '§';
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

// Kinds of design property. A type scale property or a font weight also
// rejects a bare number, while a spacing or radius property accepts one,
// because MUI multiplies it by the theme unit.
const FONT_FAMILY = 'font family';
const FONT_SHORTHAND = 'font shorthand';
const FONT_WEIGHT = 'font weight';
const TYPE_SCALE = 'type scale';
const SPACING = 'spacing';

function camelCase(name) {
  return name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

function designKind(property) {
  const name = camelCase(property);
  if (name === 'fontFamily') return FONT_FAMILY;
  if (name === 'font') return FONT_SHORTHAND;
  if (name === 'fontWeight') return FONT_WEIGHT;
  if (['fontSize', 'lineHeight'].includes(name)) return TYPE_SCALE;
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

// A colour property, or a shorthand that may hold a colour.
function isColourProperty(property) {
  const name = camelCase(property).toLowerCase();
  return (
    name.endsWith('color') ||
    /^(background|bgcolor|border|outline|boxshadow|textshadow|fill|stroke|columnrule|textdecoration)/.test(
      name,
    )
  );
}

// Blanks every call to one of the named functions, its arguments included.
// The length stays the same, which keeps match positions valid.
function maskCalls(text, names) {
  const call = new RegExp(`\\b(?:${names.join('|')})\\(`, 'i');
  let masked = text;
  let start = masked.search(call);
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
    start = masked.search(call);
  }
  return masked;
}

function blank(text) {
  return text.replace(/[^\n]/g, ' ');
}

function compact(value) {
  return value
    .replace(new RegExp(`${PLACEHOLDER}+`, 'g'), '${}')
    .replace(/\s+/g, ' ')
    .trim();
}

// Returns true when a value of a design property holds a hard-coded literal.
// Values reached through var() and template substitutions never count.
function hasDesignLiteral(kind, value) {
  const masked = maskCalls(value, ['var']).replaceAll(PLACEHOLDER, ' ');
  const words = masked
    .replace(/[\s,/]+/g, ' ')
    .trim()
    .toLowerCase();
  if (kind === FONT_FAMILY || kind === FONT_SHORTHAND) {
    return (
      words !== '' &&
      !words
        .split(' ')
        .every(
          (word) =>
            ALLOWED_KEYWORDS.has(word) ||
            (kind === FONT_SHORTHAND && SYSTEM_FONTS.has(word)),
        )
    );
  }
  if (kind === FONT_WEIGHT && WEIGHT_KEYWORDS.test(words)) return true;
  for (const match of masked.matchAll(NUMBER)) {
    const unit = (match[1] ?? '').toLowerCase();
    if (Number.parseFloat(match[0]) === 0 || unit === '%') continue;
    if (unit === '') {
      if (kind === TYPE_SCALE || kind === FONT_WEIGHT) return true;
    } else if (!OTHER_UNITS.has(unit)) {
      return true;
    }
  }
  return false;
}

// Finds the hex and functional colours in a piece of text. The property is the
// CSS declaration the colour sits in when the text holds one, or else the
// given name.
function colourFindings(text, fallbackProperty) {
  const masked = maskCalls(text, ['var']);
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

// Finds the CSS colour names in the value of a colour property, outside var()
// and url(), and not as part of a longer name such as grey.100.
function colourWords(text) {
  const masked = maskCalls(text, ['var', 'url']);
  return [...masked.matchAll(COLOUR_WORD)]
    .filter((match) => NAMED_COLOURS.has(match[0].toLowerCase()))
    .map((match) => ({ offset: match.index, value: match[0] }));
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

// Collects the literals a property value can take: both results of a
// condition but not its test, the fallbacks of || and ??, the result of &&,
// what a callback returns, the literals a template's substitutions return, and
// responsive values, which MUI writes as an array or as an object keyed by
// breakpoint.
function valueLeaves(node) {
  if (!node) return [];
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isJsxExpression(node)
  ) {
    return valueLeaves(node.expression);
  }
  if (ts.isConditionalExpression(node)) {
    return [...valueLeaves(node.whenTrue), ...valueLeaves(node.whenFalse)];
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if (
      operator === ts.SyntaxKind.BarBarToken ||
      operator === ts.SyntaxKind.QuestionQuestionToken
    ) {
      return [...valueLeaves(node.left), ...valueLeaves(node.right)];
    }
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) {
      return valueLeaves(node.right);
    }
    return [];
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.flatMap(valueLeaves);
  }
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.flatMap((property) =>
      ts.isPropertyAssignment(property) &&
      BREAKPOINT.test(property.name.getText())
        ? valueLeaves(property.initializer)
        : [],
    );
  }
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    return ts.isBlock(node.body)
      ? returnedLeaves(node.body)
      : valueLeaves(node.body);
  }
  if (ts.isTemplateExpression(node)) {
    return [
      node,
      ...node.templateSpans.flatMap((span) => valueLeaves(span.expression)),
    ];
  }
  if (
    ts.isStringLiteralLike(node) ||
    ts.isNumericLiteral(node) ||
    (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand))
  ) {
    return [node];
  }
  return [];
}

// Collects the literals a function body returns, leaving out the functions
// nested in it, which return their own values.
function returnedLeaves(body) {
  const found = [];
  const visit = (node) => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node)) found.push(...valueLeaves(node.expression));
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return found;
}

// Returns the source text of a string or template literal without its
// delimiters, and the position where that text starts. Each substitution of a
// template is replaced by placeholders of the same length, so that the
// template reads as one value with its positions intact.
function literalText(node, sourceFile) {
  const base = node.getStart(sourceFile);
  let text = node.getText(sourceFile);
  if (ts.isTemplateExpression(node)) {
    let from = node.head.getEnd() - 2 - base;
    for (const span of node.templateSpans) {
      const to = span.literal.getStart(sourceFile) + 1 - base;
      text =
        text.slice(0, from) +
        text.slice(from, to).replace(/[^\n]/g, PLACEHOLDER) +
        text.slice(to);
      from = span.literal.getEnd() - 2 - base;
    }
  }
  return { start: base + 1, text: text.slice(1, -1) };
}

// Returns true for the tag of a CSS-in-JS template: css, keyframes,
// injectGlobal, createGlobalStyle, or styled with an element or a component.
function isStyleTag(tag) {
  const text = tag.getText();
  return (
    /^styled\b/.test(text) ||
    /(?:^|\.)(?:css|keyframes|injectGlobal|createGlobalStyle)$/.test(text)
  );
}

// Returns the style sheets a literal holds, with their offsets in its text:
// all of it as the child of a JSX <style> element or as a CSS-in-JS template,
// whose declarations need a rule around them, or else each <style> block of
// an HTML string.
function embeddedSheets(node, text) {
  const parent = node.parent;
  if (
    ts.isJsxExpression(parent) &&
    ts.isJsxElement(parent.parent) &&
    parent.parent.openingElement.tagName.getText() === 'style'
  ) {
    return [{ offset: 0, css: text, wrap: false }];
  }
  if (
    ts.isTaggedTemplateExpression(parent) &&
    parent.template === node &&
    isStyleTag(parent.tag)
  ) {
    return [{ offset: 0, css: text, wrap: true }];
  }
  return [...text.matchAll(STYLE_BLOCK)].map((match) => ({
    offset: match.index + match[0].indexOf('>') + 1,
    css: match[1],
    wrap: false,
  }));
}

// Prepares embedded CSS for the parser without moving any line. A line that
// holds only a substitution, which in a styled template inserts declarations,
// is blanked so that it does not join the next declaration.
function sheetSource(sheet) {
  const css = sheet.css
    .split('\n')
    .map((line) =>
      new RegExp(`^\\s*${PLACEHOLDER}+\\s*;?\\s*$`).test(line)
        ? blank(line)
        : line,
    )
    .join('\n');
  return sheet.wrap ? `x{${css}}` : css;
}

function isSxType(node) {
  return !!node.type && /\bSxProps\b/.test(node.type.getText());
}

// Returns true where MUI resolves a weight key through theme.typography: a
// system prop of a component, a value under sx, and a value typed SxProps. A
// plain style object, a style prop or a theme override gets the word as it is.
function resolvesThemeKeys(node, sourceFile) {
  if (ts.isJsxAttribute(node)) {
    return /^[A-Z]/.test(node.parent.parent.tagName.getText(sourceFile));
  }
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isJsxAttribute(current)) {
      return propertyNameText(current.name, sourceFile) === 'sx';
    }
    if (
      ts.isPropertyAssignment(current) &&
      propertyNameText(current.name, sourceFile) === 'sx'
    ) {
      return true;
    }
    if (
      (ts.isVariableDeclaration(current) ||
        ts.isPropertyDeclaration(current) ||
        ts.isParameter(current) ||
        ts.isAsExpression(current) ||
        ts.isSatisfiesExpression(current) ||
        ts.isFunctionLike(current)) &&
      isSxType(current)
    ) {
      return true;
    }
    if (
      ts.isJsxElement(current) ||
      ts.isJsxSelfClosingElement(current) ||
      ts.isFunctionDeclaration(current) ||
      ts.isMethodDeclaration(current) ||
      ts.isClassLike(current)
    ) {
      return false;
    }
  }
  return false;
}

function propertyFindings(property, initializer, sourceFile, themeKeys) {
  const kind = designKind(property);
  const holdsColour = isColourProperty(property);
  if (!kind && !holdsColour) return [];
  const found = [];
  for (const leaf of valueLeaves(initializer)) {
    if (!ts.isStringLiteralLike(leaf) && !ts.isTemplateExpression(leaf)) {
      const number = leaf.getText(sourceFile);
      if (
        (kind === TYPE_SCALE || kind === FONT_WEIGHT) &&
        Number.parseFloat(number) !== 0
      ) {
        found.push({ position: leaf.getStart(sourceFile), value: number });
      }
      continue;
    }
    const { start, text } = literalText(leaf, sourceFile);
    const isThemeWeight =
      kind === FONT_WEIGHT &&
      themeKeys &&
      THEME_WEIGHTS.has(text.trim().toLowerCase());
    if (kind && !isThemeWeight && hasDesignLiteral(kind, text)) {
      found.push({ position: leaf.getStart(sourceFile), value: compact(text) });
    }
    if (holdsColour) {
      for (const word of colourWords(text)) {
        found.push({ position: start + word.offset, value: word.value });
      }
    }
  }
  return found.map((finding) => ({ ...finding, property }));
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

  const scanLiteral = (node) => {
    const { start, text } = literalText(node, sourceFile);
    let rest = text;
    for (const sheet of embeddedSheets(node, text)) {
      let sheetFindings;
      try {
        sheetFindings = scanStylesheet(path, sheetSource(sheet));
      } catch {
        // A block that is not valid CSS on its own is left to the colour
        // scan below, which needs no parse.
        continue;
      }
      const firstLine = lineOf(start + sheet.offset);
      for (const finding of sheetFindings) {
        found.push({ ...finding, line: firstLine + finding.line - 1 });
      }
      rest =
        rest.slice(0, sheet.offset) +
        blank(sheet.css) +
        rest.slice(sheet.offset + sheet.css.length);
    }
    const context = contextName(node, sourceFile);
    for (const colour of colourFindings(rest, context)) {
      found.push({
        line: lineOf(start + colour.offset),
        property: colour.property,
        value: colour.value,
      });
    }
  };

  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
      scanLiteral(node);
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
      for (const finding of propertyFindings(
        property,
        initializer,
        sourceFile,
        designKind(property) === FONT_WEIGHT &&
          resolvesThemeKeys(node, sourceFile),
      )) {
        found.push({
          line: lineOf(finding.position),
          property: finding.property,
          value: finding.value,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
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
    if (isColourProperty(property)) {
      for (const word of colourWords(value)) {
        found.push({ line, property, value: word.value });
      }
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
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error.message}`);
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Checks that a baseline maps each file to entries with positive whole counts,
// so that no malformed count can make a comparison pass.
function validateBaseline(baseline, label) {
  if (!isPlainObject(baseline)) {
    throw new Error(`${label} must map each file to its entries`);
  }
  for (const [path, entries] of Object.entries(baseline)) {
    if (!isPlainObject(entries)) {
      throw new Error(`${label}: ${path} must map each entry to its count`);
    }
    for (const [entry, count] of Object.entries(entries)) {
      if (!Number.isSafeInteger(count) || count < 1) {
        throw new Error(
          `${label}: ${path} ${entry} has count ${JSON.stringify(count)}, which is not a positive whole number`,
        );
      }
    }
  }
  return baseline;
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

function git(root, options) {
  return execFileSync('git', options, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

// Reads the baseline at a ref. Only a ref whose tree has no baseline file
// returns null; a failed read or a malformed file stops the run.
function readBaselineAt(root, ref) {
  try {
    git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  } catch {
    throw new Error(`git cannot resolve ${ref}`);
  }
  const label = `${BASELINE_PATH} at ${ref}`;
  const listed = git(root, [
    'ls-tree',
    '--name-only',
    `${ref}^{commit}`,
    '--',
    BASELINE_PATH,
  ]);
  if (listed.trim() === '') return null;
  const text = git(root, ['show', `${ref}:./${BASELINE_PATH}`]);
  let baseline;
  try {
    baseline = JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`);
  }
  return validateBaseline(baseline, label);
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
    baseline = validateBaseline(readJson(baselineFile, {}), BASELINE_PATH);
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
