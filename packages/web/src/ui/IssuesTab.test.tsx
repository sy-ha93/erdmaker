import type { Issue } from '@erdmaker/core';
import { act, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import {
  change,
  example,
  openApp,
  renderWith,
  tearDownApps,
} from '../testing/app';
import { replaceIn, tinyModel } from '../testing/model-text';
import { IssuesTab } from './right/IssuesTab';

afterEach(tearDownApps);

const issue = (
  n: number,
  severity: Issue['severity'],
  line?: number,
): Issue => ({
  rule: 'R01',
  severity,
  file: `entities/e${n}.yaml`,
  path: '',
  ...(line === undefined ? {} : { line, column: 3 }),
  message: `message ${n}`,
});

const rowText = (n: number) =>
  [...screen.getByTestId(`issue-row-${n}`).querySelectorAll('span')].map(
    (part) => part.textContent,
  );

async function withIssues(issues: Issue[]) {
  const h = await openApp();
  change(() =>
    h.store.setState({ loaded: { ...h.store.getState().loaded!, issues } }),
  );
  renderWith(h, <IssuesTab />);
  return h;
}

describe('검증 탭', () => {
  test('no issues: "문제 없음" and no list', async () => {
    const h = await openApp();
    renderWith(h, <IssuesTab />);
    expect(screen.getByTestId('issue-empty').textContent).toBe('문제 없음');
    expect(screen.queryByTestId('issue-list')).toBeNull();
  });

  test('errors first, then warnings, each in the core’s order; rows numbered from 0', async () => {
    await withIssues([
      issue(1, 'warning', 1),
      issue(2, 'error', 2),
      issue(3, 'warning', 3),
      issue(4, 'error', 4),
    ]);
    const rows = [...screen.getByTestId('issue-list').querySelectorAll('li')];
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
      'issue-row-0',
      'issue-row-1',
      'issue-row-2',
      'issue-row-3',
    ]);
    expect([0, 1, 2, 3].map((n) => rowText(n)[3])).toEqual([
      ' — message 2',
      ' — message 4',
      ' — message 1',
      ' — message 3',
    ]);
  });

  test('a row: severity, <file>:<line>:<column>, what it is with the core’s words, [<rule>]', async () => {
    await withIssues([issue(1, 'error', 7), issue(2, 'warning')]);
    expect(rowText(0)).toEqual([
      '오류',
      'entities/e1.yaml:7:3',
      '형식의 규칙에 맞지 않습니다 — message 1',
      ' — message 1',
      '[R01]',
    ]);
    // No place in the file: the file alone, as the CLI prints it.
    expect(rowText(1)).toEqual([
      '경고',
      'entities/e2.yaml',
      '형식의 규칙에 맞지 않습니다 — message 2',
      ' — message 2',
      '[R01]',
    ]);
    expect(screen.queryByTestId('issue-more')).toBeNull();
  });

  test('200 rows at most, then "외 <n>건"', async () => {
    const many = Array.from({ length: 205 }, (_, n) =>
      issue(n, 'error', n + 1),
    );
    await withIssues(many);
    expect(
      screen.getByTestId('issue-list').querySelectorAll('li'),
    ).toHaveLength(200);
    expect(screen.getByTestId('issue-row-199')).toBeTruthy();
    expect(screen.queryByTestId('issue-row-200')).toBeNull();
    expect(screen.getByTestId('issue-more').textContent).toBe('외 5건');
  });

  test('exactly 200 rows: no "외" line', async () => {
    await withIssues(
      Array.from({ length: 200 }, (_, n) => issue(n, 'warning', 1)),
    );
    expect(screen.queryByTestId('issue-more')).toBeNull();
  });

  test('a broken entity file read by the controller: its schema error is a row', async () => {
    const files = replaceIn(
      example(),
      'entities/tag.yaml',
      'name: 태그\n',
      'name: 태그\nbogus: 1\n',
    );
    const h = await openApp(files);
    renderWith(h, <IssuesTab />);
    expect(h.store.getState().issues.errors).toBeGreaterThan(0);
    expect(rowText(0)[0]).toBe('오류');
    expect(rowText(0)[1]).toMatch(/^entities\/tag\.yaml(:[0-9]+){2}$/);
  });

  test('F10 FR-04: an issue with no place in its file shows <file> <path>', async () => {
    const at = issue(1, 'error');
    await withIssues([{ ...at, path: '/attributes/0/domain' }]);
    expect(rowText(0)[1]).toBe('entities/e1.yaml /attributes/0/domain');
  });

  test('F10 FR-04: right after an edit the validator’s issues have no place: file and path', async () => {
    const files = replaceIn(
      tinyModel('m'),
      'entities/thing.yaml',
      '    type:\n      base: integer\n',
      '    domain: nope\n',
    );
    const h = await openApp(files);
    renderWith(h, <IssuesTab />);
    expect(rowText(0)[1]).toMatch(/^entities\/thing\.yaml:[0-9]+:[0-9]+$/);
    let ok = false;
    await act(async () => {
      const result = await h.store.getState().execute({
        type: 'entity.update',
        id: 'thing',
        set: { definition: '물건' },
      });
      ok = result.ok;
    });
    expect(ok).toBe(true);
    expect(rowText(0)[1]).toBe('entities/thing.yaml /attributes/0/domain');
    expect(rowText(0)[3]).toBe('[R02]');
  });
});
