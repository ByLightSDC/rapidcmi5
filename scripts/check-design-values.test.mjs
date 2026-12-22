// Runs scripts/check-design-values.mjs against small repositories built from
// the files in scripts/design-values-fixtures/, and checks what a caller sees:
// the exit code, the output lines and the baseline file.
//
// Usage: node --test scripts/check-design-values.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SCRIPTS = dirname(fileURLToPath(import.meta.url));
const CHECK = join(SCRIPTS, 'check-design-values.mjs');
const FIXTURES = join(SCRIPTS, 'design-values-fixtures');
const TOKENS = join(SCRIPTS, '../packages/ui/src/lib/styles/theme/tokens.ts');
const BASELINE = 'scripts/design-values-baseline.json';
const EXCEPTIONS = 'scripts/design-values-exceptions.json';
const PANEL = 'apps/demo/src/app/Panel.tsx';
const COLOUR_ADVICE =
  'use a theme role (theme.palette.*) in MUI or var(--rc-*) in CSS; see packages/ui/src/lib/styles/theme/';
const VALUE_ADVICE =
  'use a theme value (theme.typography.*, theme.spacing(), theme.shape.*) in MUI or var(--rc-*) in CSS; see packages/ui/src/lib/styles/theme/';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function writeJson(root, path, value) {
  writeFileSync(join(root, path), `${JSON.stringify(value, null, 2)}\n`);
}

function readBaseline(root) {
  return JSON.parse(readFileSync(join(root, BASELINE), 'utf8'));
}

// Places fixtures at product paths, given as { productPath: fixtureName }.
function place(root, files) {
  for (const [path, fixture] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    cpSync(join(FIXTURES, fixture), join(root, path));
  }
}

function makeRoot(files, { baseline, exceptions } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'design-values-'));
  roots.push(root);
  mkdirSync(join(root, 'scripts'));
  place(root, files);
  if (baseline) writeJson(root, BASELINE, baseline);
  if (exceptions) writeJson(root, EXCEPTIONS, exceptions);
  return root;
}

function check(root, ...options) {
  const result = spawnSync(
    process.execPath,
    [CHECK, '--root', root, ...options],
    { encoding: 'utf8' },
  );
  return {
    status: result.status,
    lines: result.stdout.split('\n').filter(Boolean),
    stderr: result.stderr,
  };
}

function git(root, ...options) {
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Design values test',
      '-c',
      'user.email=design-values@example.invalid',
      ...options,
    ],
    { cwd: root, stdio: 'ignore' },
  );
}

// Commits the current baseline in a new repository and names that commit
// "base", as the release branch is named in CI.
function commitBase(root) {
  git(root, 'init', '--quiet');
  git(root, 'add', BASELINE);
  git(root, 'commit', '--quiet', '-m', 'base');
  git(root, 'branch', 'base');
}

describe('new values', () => {
  it('fails on a new hex colour and names its file and line', () => {
    const root = makeRoot({ [PANEL]: 'new-colour.tsx' });

    const result = check(root);

    assert.equal(result.status, 1);
    assert.deepEqual(
      result.lines.filter((line) => line.startsWith('apps/')),
      [`${PANEL}:2  #3C59A2 in backgroundColor: ${COLOUR_ADVICE}`],
    );
  });

  it('passes a value its file baseline holds', () => {
    const root = makeRoot(
      { [PANEL]: 'new-colour.tsx' },
      { baseline: { [PANEL]: { 'backgroundColor=#3C59A2': 1 } } },
    );

    assert.equal(check(root).status, 0);
  });

  it('fails a second copy of a value the baseline holds once', () => {
    const root = makeRoot(
      { [PANEL]: 'duplicate-colour.tsx' },
      { baseline: { [PANEL]: { 'backgroundColor=#3C59A2': 1 } } },
    );

    const result = check(root);

    assert.equal(result.status, 1);
    assert.deepEqual(
      result.lines.filter((line) => line.startsWith('apps/')),
      [3, 4].map(
        (line) =>
          `${PANEL}:${line}  #3C59A2 in backgroundColor: ${COLOUR_ADVICE} (2 in this file, the baseline holds 1)`,
      ),
    );
  });

  it('allows no finding in a file the baseline does not name', () => {
    const root = makeRoot(
      { [PANEL]: 'new-colour.tsx' },
      {
        baseline: {
          'apps/demo/src/app/Other.tsx': { 'backgroundColor=#3C59A2': 1 },
        },
      },
    );

    assert.equal(check(root).status, 1);
  });
});

describe('baseline ratchet', () => {
  it('passes a removed value and --update shrinks the baseline', () => {
    const root = makeRoot(
      { [PANEL]: 'new-colour.tsx' },
      {
        baseline: {
          [PANEL]: { 'backgroundColor=#3C59A2': 1, 'color=white': 1 },
        },
      },
    );

    const result = check(root);
    assert.equal(result.status, 0);
    assert.ok(
      result.lines.includes(
        'Baseline entries no longer found: 1. Run node scripts/check-design-values.mjs --update to shrink the baseline.',
      ),
    );

    assert.equal(check(root, '--update').status, 0);
    assert.deepEqual(readBaseline(root), {
      [PANEL]: { 'backgroundColor=#3C59A2': 1 },
    });
  });

  it('writes sorted entries with their counts on --update', () => {
    const root = makeRoot({
      [PANEL]: 'two-colours.tsx',
      'apps/demo/src/app/Duplicate.tsx': 'duplicate-colour.tsx',
    });

    assert.equal(check(root, '--update').status, 0);
    assert.equal(
      readFileSync(join(root, BASELINE), 'utf8'),
      `${JSON.stringify(
        {
          'apps/demo/src/app/Duplicate.tsx': { 'backgroundColor=#3C59A2': 2 },
          [PANEL]: { 'backgroundColor=#3C59A2': 1, 'color=white': 1 },
        },
        null,
        2,
      )}\n`,
    );
    assert.equal(check(root).status, 0);
  });

  it('fails a baseline that holds an entry the base baseline does not', () => {
    const root = makeRoot(
      { [PANEL]: 'new-colour.tsx' },
      { baseline: { [PANEL]: { 'backgroundColor=#3C59A2': 1 } } },
    );
    commitBase(root);
    place(root, { [PANEL]: 'two-colours.tsx' });
    assert.equal(check(root, '--update').status, 0);

    const result = check(root, '--base', 'base');

    assert.equal(result.status, 1);
    assert.deepEqual(
      result.lines.filter((line) => line.startsWith('scripts/')),
      [
        `${BASELINE}  ${PANEL} color=white: count 1 here, 0 at base; the baseline may only shrink`,
      ],
    );
  });

  it('passes a baseline that shrank against the base baseline', () => {
    const root = makeRoot(
      { [PANEL]: 'two-colours.tsx' },
      {
        baseline: {
          [PANEL]: { 'backgroundColor=#3C59A2': 1, 'color=white': 1 },
        },
      },
    );
    commitBase(root);
    place(root, { [PANEL]: 'new-colour.tsx' });
    assert.equal(check(root, '--update').status, 0);

    assert.equal(check(root, '--base', 'base').status, 0);
  });

  it('skips the shrink check when the base has no baseline yet', () => {
    const root = makeRoot(
      { [PANEL]: 'new-colour.tsx' },
      { baseline: { [PANEL]: { 'backgroundColor=#3C59A2': 1 } } },
    );
    git(root, 'init', '--quiet');
    git(root, 'commit', '--quiet', '--allow-empty', '-m', 'base');

    const result = check(root, '--base', 'HEAD');

    assert.equal(result.status, 0);
    assert.ok(
      result.lines.includes(
        `HEAD has no ${BASELINE}, so the shrink check is skipped.`,
      ),
    );
  });

  it('refuses a base ref git cannot resolve', () => {
    const root = makeRoot({ [PANEL]: 'new-colour.tsx' });
    git(root, 'init', '--quiet');

    const result = check(root, '--base', 'no-such-ref');

    assert.equal(result.status, 2);
    assert.match(result.stderr, /git cannot resolve no-such-ref/);
  });
});

describe('exceptions', () => {
  it('does not scan a file an exception names, and still scans the rest', () => {
    const root = makeRoot(
      {
        [PANEL]: 'new-colour.tsx',
        'apps/other/src/Panel.tsx': 'new-colour.tsx',
      },
      {
        exceptions: [
          {
            path: 'apps/demo/src/**',
            reason: 'The fixture stands for course content.',
          },
        ],
      },
    );

    const result = check(root);

    assert.equal(result.status, 1);
    assert.deepEqual(
      result.lines.filter((line) => line.startsWith('apps/')),
      [
        `apps/other/src/Panel.tsx:2  #3C59A2 in backgroundColor: ${COLOUR_ADVICE}`,
      ],
    );
  });

  it('refuses an exception without a reason', () => {
    const root = makeRoot(
      { [PANEL]: 'new-colour.tsx' },
      { exceptions: [{ path: 'apps/demo/src/**', reason: ' ' }] },
    );

    const result = check(root);

    assert.equal(result.status, 2);
    assert.match(
      result.stderr,
      /each exception needs a path glob and a reason/,
    );
  });
});

describe('what counts as a design value', () => {
  it('passes comments, var() fallbacks, bare sx spacing and allowed keywords', () => {
    const root = makeRoot({
      [PANEL]: 'allowed.tsx',
      'apps/demo/src/app/card.css': 'allowed.css',
    });

    const result = check(root);

    assert.equal(result.status, 0);
    assert.ok(
      result.lines.at(-1).endsWith('. New hard-coded design values: 0.'),
    );
  });

  it('fails a 12px padding', () => {
    const root = makeRoot({ [PANEL]: 'padding.tsx' });

    const result = check(root);

    assert.equal(result.status, 1);
    assert.deepEqual(
      result.lines.filter((line) => line.startsWith('apps/')),
      [`${PANEL}:4  12px in padding: ${VALUE_ADVICE}`],
    );
  });

  it('fails a font-family literal in CSS', () => {
    const root = makeRoot({ 'apps/demo/src/app/card.css': 'font-family.css' });

    const result = check(root);

    assert.equal(result.status, 1);
    assert.deepEqual(
      result.lines.filter((line) => line.startsWith('apps/')),
      [
        `apps/demo/src/app/card.css:2  Arial, sans-serif in font-family: ${VALUE_ADVICE}`,
      ],
    );
  });

  it('records each kind of literal in TSX', () => {
    const root = makeRoot({ [PANEL]: 'flagged.tsx' });

    assert.equal(check(root, '--update').status, 0);
    assert.deepEqual(Object.keys(readBaseline(root)[PANEL]), [
      'borderRadius=4px',
      'boxShadow=rgba(0, 0, 0, 0.2)',
      'color=red',
      'fontFamily=Roboto, sans-serif',
      'fontSize=0.75rem',
      'fontSize=14',
      'fontWeight=600',
      'letterSpacing=0.02em',
      'lineHeight=1.5',
      'm=1rem',
    ]);
  });

  it('records each kind of literal in CSS', () => {
    const root = makeRoot({ 'apps/demo/src/app/card.css': 'flagged.css' });

    assert.equal(check(root, '--update').status, 0);
    assert.deepEqual(
      Object.keys(readBaseline(root)['apps/demo/src/app/card.css']),
      [
        'background=rgb(0 0 0 / 50%)',
        'border-color=red',
        'border-radius=4px',
        'color=#fff',
        'font-size=12px',
        'font-weight=600',
        'gap=0.5rem',
        'line-height=1.5',
        'margin-top=-2px',
        'padding=4px 8px',
      ],
    );
  });

  it('skips tests, specs, e2e, assets and generated clients but scans stories', () => {
    const root = makeRoot({
      'apps/demo/src/app/Panel.spec.tsx': 'new-colour.tsx',
      'apps/demo/src/app/Panel.test.tsx': 'new-colour.tsx',
      'apps/demo/src/test/Panel.tsx': 'new-colour.tsx',
      'apps/demo/src/e2e/Panel.tsx': 'new-colour.tsx',
      'apps/demo/src/assets/Panel.tsx': 'new-colour.tsx',
      'apps/demo-e2e/src/Panel.tsx': 'new-colour.tsx',
      'packages/client/src/api/Panel.tsx': 'new-colour.tsx',
      'libs/demo/src/Panel.tsx': 'new-colour.tsx',
      'apps/demo/src/app/Panel.stories.tsx': 'new-colour.tsx',
    });
    mkdirSync(join(root, 'packages/client/src/api/.openapi-generator'));

    const result = check(root);

    assert.equal(result.status, 1);
    assert.deepEqual(
      result.lines.filter((line) => /^(apps|packages|libs)\//.test(line)),
      [
        `apps/demo/src/app/Panel.stories.tsx:2  #3C59A2 in backgroundColor: ${COLOUR_ADVICE}`,
      ],
    );
  });
});

// Returns the baseline entries --update records for one fixture.
function recorded(fixture, path) {
  const root = makeRoot({ [path]: fixture });
  assert.equal(check(root, '--update').status, 0);
  return readBaseline(root)[path] ?? {};
}

describe('template literals', () => {
  it('reads a template as one value, with the literals its substitutions return', () => {
    assert.deepEqual(recorded('templates.tsx', PANEL), {
      'background=rgba(0,0,0,${})': 1,
      'color=red': 1,
      'fontSize=14px': 1,
      'fontSize=18px': 1,
    });
  });

  it('passes a substitution alone and a var() whose name is a substitution', () => {
    assert.deepEqual(recorded('templates-allowed.tsx', PANEL), {});
  });
});

describe('property values', () => {
  it('follows callback results and breakpoint values, and colour words in shorthands', () => {
    assert.deepEqual(recorded('property-values.tsx', PANEL), {
      'border=red': 1,
      'borderColor=blue': 1,
      'margin=3px': 1,
      'padding=17px': 1,
      'padding=2rem': 1,
    });
  });

  it('passes a literal in a condition and MUI palette paths', () => {
    assert.deepEqual(recorded('property-values-allowed.tsx', PANEL), {});
  });
});

describe('CSS coverage', () => {
  it('records colour words in shorthands and gradients, the font shorthand, weight keywords and every length unit', () => {
    assert.deepEqual(recorded('shorthands.css', 'apps/demo/src/app/card.css'), {
      'background=blue': 1,
      'background=red': 1,
      'border=red': 1,
      'font-weight=bold': 1,
      'font=600 16px/1.5 Arial': 1,
      'padding=2dvh': 1,
    });
  });

  it('passes colour words in a url(), var() shorthands, font keywords and transitions', () => {
    assert.deepEqual(
      recorded('shorthands-allowed.css', 'apps/demo/src/app/card.css'),
      {},
    );
  });
});

describe('embedded style sheets', () => {
  it('scans a <style> block in a string once, at its own lines', () => {
    const path = 'apps/demo/src/app/splash.ts';
    const root = makeRoot({ [path]: 'embedded-style.ts' });

    const result = check(root);

    assert.equal(result.status, 1);
    assert.deepEqual(
      result.lines.filter((line) => line.startsWith('apps/')),
      [
        `${path}:7  28px in padding: ${VALUE_ADVICE}`,
        `${path}:8  #fff in color: ${COLOUR_ADVICE}`,
      ],
    );
  });

  it('scans the text of a JSX <style> element once', () => {
    assert.deepEqual(recorded('embedded-style.tsx', PANEL), {
      'border-color=#374151': 1,
      'font-size=12px': 1,
    });
  });
});

describe('baseline validation', () => {
  for (const [label, count] of [
    ['text', 'oops'],
    ['an object', {}],
    ['zero', 0],
    ['a fraction', 1.5],
  ]) {
    it(`refuses ${label} as a count`, () => {
      const root = makeRoot(
        { [PANEL]: 'new-colour.tsx' },
        { baseline: { [PANEL]: { 'backgroundColor=#3C59A2': count } } },
      );

      const result = check(root);

      assert.equal(result.status, 2);
      assert.match(result.stderr, /count/);
    });
  }

  it('refuses an invalid count in the base baseline', () => {
    const root = makeRoot(
      { [PANEL]: 'new-colour.tsx' },
      { baseline: { [PANEL]: { 'backgroundColor=#3C59A2': 'oops' } } },
    );
    commitBase(root);
    writeJson(root, BASELINE, { [PANEL]: { 'backgroundColor=#3C59A2': 1 } });

    const result = check(root, '--base', 'base');

    assert.equal(result.status, 2);
    assert.match(result.stderr, /at base.*count/);
  });

  it('refuses a base baseline that is not JSON instead of skipping', () => {
    const root = makeRoot({ [PANEL]: 'new-colour.tsx' });
    writeFileSync(join(root, BASELINE), '{ not json');
    commitBase(root);
    writeJson(root, BASELINE, { [PANEL]: { 'backgroundColor=#3C59A2': 1 } });

    const result = check(root, '--base', 'base');

    assert.equal(result.status, 2);
    assert.match(result.stderr, /at base/);
  });
});

describe('theme keys and tagged templates', () => {
  it('passes a theme weight key where MUI resolves it and flags it elsewhere', () => {
    assert.deepEqual(recorded('sx-weight.tsx', PANEL), {
      'fontWeight=700': 1,
      'fontWeight=bold': 2,
      'fontWeight=lighter': 1,
    });
  });

  it('applies the CSS rules to tagged css, styled and keyframes templates', () => {
    assert.deepEqual(recorded('tagged-templates.tsx', PANEL), {
      'background=blue': 1,
      'border-color=#123456': 1,
      'border-radius=3px': 1,
      'color=red': 1,
      'font-size=13px': 1,
      'margin=9px': 1,
      'padding=17px': 1,
    });
  });
});

describe('theme tokens', () => {
  // The desktop main process imports tokens.ts through a path alias without
  // React or MUI, so the file must not import anything.
  it('tokens.ts imports nothing', () => {
    const source = ts.createSourceFile(
      TOKENS,
      readFileSync(TOKENS, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const imports = [];
    const visit = (node) => {
      const isImport =
        ts.isImportDeclaration(node) ||
        ts.isImportEqualsDeclaration(node) ||
        (ts.isExportDeclaration(node) && node.moduleSpecifier) ||
        ts.isImportTypeNode(node) ||
        (ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) &&
              node.expression.text === 'require')));
      if (isImport) imports.push(node.getText(source));
      ts.forEachChild(node, visit);
    };
    visit(source);

    assert.deepEqual(imports, []);
  });
});
