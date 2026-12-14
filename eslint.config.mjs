import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * the React Compiler rules of eslint-plugin-react-hooks 7 (refs, immutability, set-state-in-effect, ...) are warnings only:
 * an r3f scene reads and writes refs and three.js objects during render and in effects on purpose, and the app does not use the React Compiler
 */
const reactCompilerRulesAsWarnings = Object.fromEntries(
    Object.keys(reactHooks.configs.flat.recommended.rules)
        .filter((rule) => rule !== 'react-hooks/rules-of-hooks' && rule !== 'react-hooks/exhaustive-deps')
        .map((rule) => [rule, 'warn'])
);

export default defineConfig([
    globalIgnores(['build', 'node_modules', 'public']),
    {
        files: ['src/**/*.{ts,tsx}'],
        extends: [js.configs.recommended, tseslint.configs.recommended, reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
        languageOptions: {
            ecmaVersion: 2020,
            globals: globals.browser,
        },
        rules: {
            ...reactCompilerRulesAsWarnings,
            // tsconfig has strict off, any is used where three.js or geojson types get in the way
            '@typescript-eslint/no-explicit-any': 'warn',
            // const { id, ...rest } = obj is used to leave properties out of a copy, a leading _ marks a deliberately unused name
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    ignoreRestSiblings: true,
                    argsIgnorePattern: '^_',
                    varsIgnorePattern: '^_',
                    caughtErrorsIgnorePattern: '^_',
                    destructuredArrayIgnorePattern: '^_',
                },
            ],
        },
    },
    {
        files: ['scripts/**/*.{js,mjs}', '*.{js,mjs}'],
        extends: [js.configs.recommended],
        languageOptions: {
            globals: globals.node,
        },
    },
]);
