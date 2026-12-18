import type { OxlintConfig, OxlintOverride } from 'oxlint';

import { namingConventionOptions } from '../plugins/typescript.js';

import { globs, scriptExtensions, testGlobs, testHelperGlobs } from './globs.js';
import { type OxlintOptions, resolveOptions } from './options.js';
import { jsPlugins } from './plugins.js';
import { coreRules, correctnessExtras, jsRules, on, tsRules } from './rules/core.js';
import { importOrderRules } from './rules/imports.js';
import { fileNamingRules, reactCompilerRules, reactRules, reactTsxRules } from './rules/react.js';
import { stylisticJsxRules, stylisticRules } from './rules/stylistic.js';
import { jestRules, mochaRules, playwrightRules, vitestRules } from './rules/tests.js';
import { typeAwareOff, typeAwareRules } from './rules/type-aware.js';
import { pointOxlintAtTsgolint } from './tsgolint.js';

export type { OxlintOptions } from './options.js';

// perfectionist sorts with localeCompare by default ('123..AaBbCc..'). we want uppercase before lowercase and
// symbols first; only the needed part of the alphabet is listed
const alphabet = '_-.@/#~$0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * Build the shared oxlint configuration.
 *
 * Use it through `extends` so a project can layer its own rules, ignores and overrides on top:
 *
 *   export default defineConfig({ extends: [oxlint({ react: true, vitest: true })], ignorePatterns: ['public'] });
 *
 * Everything file-scoped (environments, globals, per-language rules) is expressed as overrides, because oxlint's
 * `extends` inherits rules, plugins, jsPlugins, options and overrides but drops top-level env, globals and
 * settings.
 *
 * Type-aware linting is on: `options.typeAware` is inherited into the consumer's root config, the only place
 * oxlint reads it, and the same option inherited into nested configs is ignored, so one `extends` per config is
 * all a monorepo needs. `typescript/no-for-in-array` therefore runs out of the box on ts files, as it did in v3.
 * The `typeChecked` tier, `fullCorrectness` and type-aware rules for js files (`typeAwareJs`) stay opt-in. A
 * consumer turns type-aware linting off with `options: { typeAware: false }` in its root config (verified to win
 * over the inherited value).
 *
 * The react, jest and vitest plugins are enabled inside the overrides for the files they apply to, as v3 did
 * with per-file config blocks. A plugin listed in an override is added for the matched files only, and the
 * `categories` setting does not reach it, so every rule of such a plugin is listed explicitly. Enabling those
 * plugins at the top level would apply their category rules to every file: jest's expect rules to test helpers,
 * React Compiler and react-hooks rules to plain ts files. The price: a consumer override that changes one of
 * these rules must list the plugin as well (`{ files, plugins: ['react'], rules }`), or oxlint drops the rule.
 */
export function oxlint(options: OxlintOptions = {}): OxlintConfig {
  const o = resolveOptions(options);
  pointOxlintAtTsgolint();

  const plugins: NonNullable<OxlintConfig['plugins']> = [
    'eslint',
    'typescript',
    'unicorn',
    'oxc',
    'import',
  ];
  if (o.a11y) plugins.push('jsx-a11y');

  const overrides: OxlintOverride[] = [
    {
      files: [globs.all],
      env: { node: true },
      rules: {
        ...coreRules(o.console),
        ...stylisticRules(o.indent),
        // the correctness category enables type-aware rules for every file, they are switched on for ts below
        ...typeAwareOff,
        ...(o.fullCorrectness && on(correctnessExtras.all)),
      },
    },
    {
      files: [globs.ts],
      rules: {
        ...tsRules(),
        ...(o.fullCorrectness && on(correctnessExtras.ts)),
        ...typeAwareRules(o.typeChecked, o.fullCorrectness),
        'typescript-js/naming-convention': ['error', ...namingConventionOptions],
      },
    },
    {
      files: [globs.js],
      rules: jsRules(),
    },
  ];

  const typeAwareJsFiles = o.typeAwareJs === true ? [globs.js] : o.typeAwareJs || [];
  if (typeAwareJsFiles.length > 0) {
    overrides.push({
      files: typeAwareJsFiles,
      rules: typeAwareRules(o.typeChecked, o.fullCorrectness),
    });
  }

  if (o.react) {
    overrides.push(
      {
        files: [globs.jsx],
        env: { browser: true },
        plugins: ['react'],
        rules: {
          ...stylisticJsxRules(o.indent),
          ...reactRules(),
          ...reactCompilerRules(o.reactCompiler),
        },
      },
      { files: [globs.tsx], rules: reactTsxRules() },
    );
  }

  if (o.jest) {
    overrides.push({
      files: testGlobs(o.testsDir),
      env: { jest: true },
      globals: { DB: 'readonly', GQL: 'readonly', Setup: 'readonly', app: 'readonly' },
      plugins: ['jest'],
      rules: jestRules(o.console),
    });
  }

  if (o.vitest) {
    overrides.push({
      files: testGlobs(o.testsDir),
      env: { vitest: true },
      plugins: ['vitest'],
      rules: vitestRules(o.console),
    });
  }

  if (o.mocha) {
    overrides.push(
      {
        files: testGlobs(o.testsDir, scriptExtensions),
        env: { mocha: true },
        jsPlugins: [jsPlugins.mocha()],
        rules: mochaRules(),
      },
      // helper files in testsDir which are not test suites
      { files: testHelperGlobs(o.testsDir), rules: { 'mocha/no-exports': 'off' } },
    );
  }

  if (o.playwright) {
    overrides.push({
      files: testGlobs(o.testsDir, scriptExtensions),
      jsPlugins: [jsPlugins.playwright()],
      rules: playwrightRules(),
    });
  }

  return {
    plugins,
    categories: { correctness: 'error' },
    options: { typeAware: true },
    jsPlugins: [
      jsPlugins.stylistic(),
      jsPlugins.perfectionist(),
      jsPlugins.eslintJs(),
      jsPlugins.typescriptJs(),
      jsPlugins.checkFile(),
    ],
    rules: {
      ...fileNamingRules(),
      ...importOrderRules(o.sortImports, o.tsconfig),
      'perfectionist/sort-named-imports': [
        'error',
        {
          type: 'custom',
          alphabet,
          ignoreCase: false,
          ignoreAlias: true,
          groups: ['type-import', 'value-import'],
        },
      ],
      'perfectionist/sort-named-exports': [
        'error',
        { type: 'custom', alphabet, ignoreCase: false, groups: ['type-export', 'value-export'] },
      ],
    },
    overrides,
  };
}
