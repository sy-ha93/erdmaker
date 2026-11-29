import { afterEach, describe, expect, test, vi } from 'vitest';
import { exampleModel } from '../../testing/editing.js';
import { basisOf } from './basis.js';
import { buildIndex } from './dictionary-index.js';
import { checkNaming, namingFor } from './naming.js';

vi.mock('./basis.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./basis.js')>();
  return { ...actual, basisOf: vi.fn(actual.basisOf) };
});
vi.mock('./dictionary-index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dictionary-index.js')>();
  return { ...actual, buildIndex: vi.fn(actual.buildIndex) };
});

afterEach(() => {
  vi.mocked(basisOf).mockRestore();
  vi.mocked(buildIndex).mockClear();
});

describe('이름의 기준: 같은 내부 함수', () => {
  test('replacing basisOf changes the answers of namingFor and checkNaming together', async () => {
    const model = await exampleModel();
    expect(namingFor(model, { name: '고객번호' }).status).toBe('term');
    expect(checkNaming(model).compliant).toBe(4);
    vi.mocked(basisOf).mockImplementation(() => ({
      status: 'unknown-term',
      id: 'swapped',
    }));
    expect(namingFor(model, { name: '고객번호' })).toEqual({
      status: 'unknown-term',
      candidates: [],
      truncated: false,
      unmatched: [],
    });
    const report = checkNaming(model);
    expect(report.compliant).toBe(0);
    expect(report.checked).toBe(27);
    for (const violation of report.violations) {
      expect(violation).toMatchObject({ kind: 'term', term: 'swapped' });
    }
  });

  test('one checkNaming builds the index once, and a second one on the same model not at all', async () => {
    const model = await exampleModel();
    checkNaming(model);
    expect(vi.mocked(buildIndex)).toHaveBeenCalledTimes(1);
    checkNaming(model);
    namingFor(model, { name: '고객번호' });
    expect(vi.mocked(buildIndex)).toHaveBeenCalledTimes(1);
    // Every target attribute asks the one basis function once.
    vi.mocked(basisOf).mockClear();
    checkNaming(model);
    expect(vi.mocked(basisOf)).toHaveBeenCalledTimes(27);
  });
});
