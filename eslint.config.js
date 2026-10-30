// Configuration officielle Expo : règles React, hooks et TypeScript adaptées
// à React Native. On n'y ajoute que ce que le projet impose.
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['node_modules/**', '.expo/**', 'dist/**', 'web-build/**'],
  },
  {
    rules: {
      // Règle web : React Native n'interprète pas les entités HTML, et un
      // texte français est plein d'apostrophes.
      'react/no-unescaped-entities': 'off',
      // Règles écrites pour le React Compiler, que l'app n'active pas. Elles
      // restent visibles en avertissement pour le code neuf.
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  {
    files: ['**/__tests__/**', '**/*.test.ts', '**/*.test.tsx', 'src/testing/**', 'jest.setup.js'],
    languageOptions: {
      globals: { jest: 'readonly', describe: 'readonly', it: 'readonly', expect: 'readonly', beforeEach: 'readonly', afterEach: 'readonly' },
    },
    rules: {
      // Après jest.resetModules(), seul require() recharge un module neuf.
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
]);
