// Flat config (ESLint >= 9 removed eslintrc). Phase 1 placeholder was
// .eslintrc.cjs (plan §13); this file supersedes it — see DECISIONS.md.
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

const RESTRICTED_NODE = [
  'electron',
  'fs',
  'node:fs',
  'path',
  'node:path',
  'child_process',
  'node:child_process',
  'os',
  'node:os',
  'net',
  'node:net',
];

function restricted(restrictedPaths) {
  return [
    'error',
    {
      paths: restrictedPaths.map((name) => ({ name, message: 'Forbidden by architecture boundary (plan §4.3).' })),
      patterns: [
        {
          group: ['node:*'],
          message: 'node:* imports are forbidden here (plan §4.3).',
        },
      ],
    },
  ];
}

export default tseslint.config(
  {
    ignores: ['node_modules/**', 'out/**', 'dist/**', 'dist-web/**', 'release/**', 'coverage/**', 'playwright-report/**', 'test-results/**'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
  // Renderer and shared code: no Node/Electron at all.
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'src/shared/**/*.ts'],
    rules: { 'no-restricted-imports': restricted(RESTRICTED_NODE) },
  },
  // Main-process code outside platform adapters + the entry file:
  // no direct electron / fs access (plan §4.3).
  {
    files: ['src/main/**/*.{ts,tsx}'],
    ignores: ['src/main/platform/**', 'src/main/index.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'electron', message: 'Only src/main/platform/ and entry files may import electron (§4.3).' },
            { name: 'fs', message: 'Only src/main/platform/ and entry files may import fs (§4.3).' },
            { name: 'node:fs', message: 'Only src/main/platform/ and entry files may import fs (§4.3).' },
          ],
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs', 'build/**/*.cjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        __dirname: 'readonly',
        require: 'readonly',
        module: 'readonly',
        fetch: 'readonly',
        AbortSignal: 'readonly',
      },
    },
    rules: {
      // CommonJS build hooks require() by design.
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      parserOptions: { project: false },
    },
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
    },
  },
);
