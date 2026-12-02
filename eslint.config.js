import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    'spikes/**',
    'format/**',
    'docs/**',
    '**/dist/**',
    'coverage/**',
    'packages/core/src/generated/**',
    'pnpm-lock.yaml',
    'packages/web/test-results/**',
    'packages/web/playwright-report/**',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    ...reactHooks.configs.flat['recommended-latest'],
    // Only the app source: Playwright fixtures call `use(…)`, which rules-of-hooks takes for a hook.
    // Set after the preset so that a preset with its own `files` cannot widen it.
    files: ['packages/web/src/**/*.{ts,tsx}'],
  },
  {
    files: ['packages/web/public/sw.js'],
    languageOptions: {
      globals: {
        self: 'readonly',
        caches: 'readonly',
        fetch: 'readonly',
        Request: 'readonly',
        Response: 'readonly',
        URL: 'readonly',
        console: 'readonly',
      },
    },
  },
  prettier,
);
