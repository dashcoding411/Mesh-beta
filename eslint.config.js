import js from '@eslint/js'
import globals from 'globals'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // ios/ holds a copy of the built site inside the iPhone app.
  // .claude holds Claude Code's worktrees: whole copies of the project.
  globalIgnores(['dist', 'ios', '**/.wrangler', '.claude']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    plugins: { react },
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      // Components used only as JSX (<Icon />) count as used, so unused
      // imports of any name are reported.
      'react/jsx-uses-vars': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
  {
    // TypeScript files (being adopted gradually; see tsconfig.json).
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    plugins: { react },
    languageOptions: { globals: globals.browser },
    rules: {
      'react/jsx-uses-vars': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
  {
    // Saving goes through lib/saves, which knows when a save that's reported
    // as refused really worked.
    files: ['src/**/*.{js,jsx,ts,tsx}'],
    ignores: ['src/lib/saves.ts', 'src/**/__tests__/**'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{
          name: 'firebase/firestore',
          importNames: ['addDoc', 'arrayRemove', 'arrayUnion', 'deleteDoc', 'setDoc', 'updateDoc', 'writeBatch'],
          message: 'Import it from "@/lib/saves".',
        }],
      }],
    },
  },
  {
    // Build scripts, config and tests run in Node.
    files: ['scripts/**/*.{js,mjs}', '*.config.js', 'src/**/*.test.js', 'src/**/__tests__/**'],
    languageOptions: { globals: { ...globals.node } },
  },
])
