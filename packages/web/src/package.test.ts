import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';

const WEB = join(import.meta.dirname, '..');
const ROOT = join(WEB, '..', '..');
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const web = readJson(join(WEB, 'package.json'));
const root = readJson(join(ROOT, 'package.json'));
const tsconfig = readJson(join(WEB, 'tsconfig.json'));

describe('패키지', () => {
  test('dependencies are the core, the MCP tools, the four FR-01 libraries, the Claude SDK, ELK and the Git reader with its Buffer', () => {
    expect(web.dependencies).toEqual({
      '@anthropic-ai/sdk': '^1.25.0',
      '@erdmaker/core': 'workspace:*',
      '@erdmaker/mcp': 'workspace:*',
      '@xyflow/react': '^13.0.3',
      buffer: '^6.0.3',
      elkjs: '^0.12.2',
      'isomorphic-git': '^1.45.16',
      react: '^19.3.1',
      'react-dom': '^19.3.1',
      zustand: '^5.0.15',
    });
  });

  test('devDependencies are the seven FR-01 test and build tools with their ranges', () => {
    expect(web.devDependencies).toEqual({
      '@testing-library/dom': '^10.4.2',
      '@testing-library/react': '^16.3.3',
      '@testing-library/user-event': '^14.6.14',
      '@types/react': '^19.3.3',
      '@types/react-dom': '^19.3.0',
      '@vitejs/plugin-react': '^6.3.0',
      'happy-dom': '^21.0.4',
    });
  });

  test('scripts are dev, build, preview and typecheck', () => {
    expect(web.scripts).toEqual({
      dev: 'vite',
      build: 'tsc --noEmit && vite build',
      preview: 'vite preview',
      typecheck: 'tsc -p tsconfig.test.json',
    });
  });

  test('the package is private, Apache-2.0 and an ES module', () => {
    expect(web.name).toBe('@erdmaker/web');
    expect(web.private).toBe(true);
    expect(web.license).toBe('Apache-2.0');
    expect(web.type).toBe('module');
  });

  test('the root runs Playwright with the web config for the e2e and perf projects', () => {
    expect(root.scripts['test:e2e']).toBe(
      'playwright test -c packages/web --project=e2e',
    );
    expect(root.scripts['test:e2e:perf']).toBe(
      'playwright test -c packages/web --project=perf',
    );
  });

  test('the root adds Playwright and the React hooks lint plugin', () => {
    expect(root.devDependencies['@playwright/test']).toBe('^1.65.2');
    expect(root.devDependencies['eslint-plugin-react-hooks']).toBe('^7.1.1');
  });

  test('tsconfig compiles JSX with the automatic runtime and the Vite client types', () => {
    expect(tsconfig.compilerOptions.jsx).toBe('react-jsx');
    expect(tsconfig.compilerOptions.types).toEqual(['vite/client']);
    expect(tsconfig.compilerOptions.lib).not.toContain('DOM.Iterable');
  });

  test('tsconfig keeps the tests and test helpers out of the app build', () => {
    expect(tsconfig.exclude).toEqual(
      expect.arrayContaining([
        'src/**/*.test.ts',
        'src/**/*.test.tsx',
        'src/test-setup.ts',
        'src/testing',
        'src/fs/testing',
      ]),
    );
  });

  test('the React hooks rules lint the app source but not the Playwright files', async () => {
    const eslint = new ESLint({ cwd: ROOT });
    const hookRules = async (file: string) => {
      const config = (await eslint.calculateConfigForFile(join(WEB, file))) as {
        rules?: Record<string, unknown>;
      };
      return Object.keys(config.rules ?? {}).filter((rule) =>
        rule.startsWith('react-hooks/'),
      );
    };
    expect(await hookRules('src/ui/App.tsx')).toContain(
      'react-hooks/rules-of-hooks',
    );
    expect(await hookRules('e2e/boot.spec.ts')).toEqual([]);
  });

  test('vite.config.ts uses the React plugin', () => {
    const config = readFileSync(join(WEB, 'vite.config.ts'), 'utf8');
    expect(config).toContain("import react from '@vitejs/plugin-react';");
    expect(config).toMatch(/plugins: \[react\(\)/);
  });
});
