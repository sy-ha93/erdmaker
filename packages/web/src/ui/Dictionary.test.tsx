import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { openApp, renderWith, tearDownApps } from '../testing/app';
import { termsOf, wordsOf, domainsOf } from '../view/dictionary';
import { App } from './App';

vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);

const by = (id: string) => screen.getByTestId(id);
const click = (id: string) => fireEvent.click(by(id));
const type = (id: string, value: string) =>
  fireEvent.change(by(id), { target: { value } });
const commit = (id: string, value: string) => {
  type(id, value);
  fireEvent.keyDown(by(id), { key: 'Enter' });
};

async function opened(files?: Record<string, string>) {
  const h = await openApp(files);
  renderWith(h, <App store={h.store} />);
  click('left-tab-dictionary');
  return { h, model: () => h.store.getState().loaded!.model };
}

describe('단어사전 (F13)', () => {
  test('the three kinds, the search, and an item in place of the canvas', async () => {
    await opened();
    expect(by('dictionary-row-cust').textContent).toBe('고객CUST');
    type('dictionary-search', '손님');
    expect(screen.queryByTestId('dictionary-row-ord')).toBeNull();
    click('dictionary-row-cust');
    expect(by('dictionary-pane')).toBeTruthy();
    expect(
      by('canvas-stub').closest('.canvas-place')?.hasAttribute('inert'),
    ).toBe(true);
    click('dictionary-close');
    expect(screen.queryByTestId('dictionary-pane')).toBeNull();
    type('dictionary-search', '');
    click('dictionary-kind-term');
    click('dictionary-row-cust_no');
    expect(by('term-chain').textContent).toBe('고객CUST+번호NO→CUST_NO');
    expect(by('dictionary-uses').textContent).toContain('고객.고객번호');
  });

  test('a word edited: a value, a list, and a blank name refused', async () => {
    const { model } = await opened();
    click('dictionary-row-cust');
    commit('dictionary-field-synonyms', '손님, 고객님,');
    await waitFor(() =>
      expect(wordsOf(model())[0]!.synonyms).toEqual(['손님', '고객님']),
    );
    commit('dictionary-field-synonyms', '');
    await waitFor(() =>
      expect(wordsOf(model())[0]).not.toHaveProperty('synonyms'),
    );
    commit('dictionary-field-name', ' ');
    expect(by('dictionary-field-name-error').textContent).toContain('비울 수');
  });

  test('a new term takes its words and physical name', async () => {
    const { model } = await opened();
    click('dictionary-kind-term');
    click('dictionary-new');
    type('dictionary-new-name', '고객일시');
    expect(by('term-chain').textContent).toContain('CUST_DTM');
    type('dictionary-new-domain', 'datetime');
    click('dictionary-create');
    await waitFor(() =>
      expect(termsOf(model()).at(-1)).toEqual({
        id: 'cust_dtm',
        name: '고객일시',
        words: ['cust', 'dtm'],
        physicalName: 'CUST_DTM',
        domain: 'datetime',
      }),
    );
    expect(by('dictionary-field-physicalName')).toBeTruthy();
  });

  test('a list item with a comma in it stays whole when another is added', async () => {
    const { h, model } = await opened();
    await h.store.getState().execute({
      type: 'word.update',
      id: 'cust',
      set: { synonyms: ['손님, 귀빈', '고객님'] },
    });
    click('dictionary-row-cust');
    commit('dictionary-field-synonyms', '손님, 귀빈, 고객님, 방문자');
    await waitFor(() =>
      expect(wordsOf(model())[0]!.synonyms).toEqual([
        '손님, 귀빈',
        '고객님',
        '방문자',
      ]),
    );
  });

  test('nor does it take in items that make the same text', async () => {
    const { h, model } = await opened();
    await h.store.getState().execute({
      type: 'word.update',
      id: 'cust',
      set: { synonyms: ['A', 'B', 'A, B'] },
    });
    click('dictionary-row-cust');
    commit('dictionary-field-synonyms', 'A, B, A, B, C');
    await waitFor(() =>
      expect(wordsOf(model())[0]!.synonyms).toEqual(['A', 'B', 'A, B', 'C']),
    );
  });

  test('a new domain needs a type it can read; its DBMS type is one field', async () => {
    const { model } = await opened();
    click('dictionary-kind-domain');
    click('dictionary-new');
    type('dictionary-new-name', '전화번호');
    type('dictionary-new-type', 'varchar');
    click('dictionary-create');
    expect(by('dictionary-new-error').textContent).toContain('string(100)');
    type('dictionary-new-type', 'string(20)');
    click('dictionary-create');
    await waitFor(() => by('dictionary-field-type-mysql'));
    commit('dictionary-field-type-mysql', 'varchar(20)');
    await waitFor(() =>
      expect(domainsOf(model()).at(-1)).toMatchObject({
        name: '전화번호',
        type: { base: 'string', length: 20 },
        physicalTypes: { mysql: 'varchar(20)' },
      }),
    );
  });

  test('an item in use is not deleted: the core says why; undo takes a new one away', async () => {
    const { h, model } = await opened();
    click('dictionary-row-cust');
    click('dictionary-delete');
    await waitFor(() => by('toast'));
    expect(wordsOf(model())[0]!.id).toBe('cust');
    await h.store.getState().execute({ type: 'word.create', name: '주소' });
    click('dictionary-row-juso');
    await h.store.getState().undo();
    await waitFor(() => by('dictionary-gone'));
  });

  test('the check: a missing word added on the spot is a warning less', async () => {
    const { model } = await opened();
    expect(by('naming-rate').textContent).toContain('14.8%');
    click('naming-row-0-fix-0');
    expect((by('dictionary-new-name') as HTMLInputElement).value).toBe('주소');
    type('dictionary-new-abbreviation', 'ADDR');
    click('dictionary-create');
    await waitFor(() => expect(wordsOf(model()).at(-1)!.name).toBe('주소'));
    await waitFor(() =>
      expect(by('naming-list').textContent).not.toContain('없는 단어: "주소"'),
    );
    // Going to an attribute lets go of the item over the canvas.
    click('naming-row-0-go');
    expect(screen.queryByTestId('dictionary-pane')).toBeNull();
  });

  test('a dictionary made from nothing', async () => {
    const files = (await import('../testing/app')).example();
    delete files['dictionary/standard.yaml'];
    for (const path of Object.keys(files)) {
      files[path] = files[path]!.replace(/^ +(term|domain): .*\n/gm, '');
    }
    const { h, model } = await opened(files);
    expect(by('naming-none')).toBeTruthy();
    click('dictionary-new');
    type('dictionary-new-name', '고객');
    type('dictionary-new-abbreviation', 'CUST');
    click('dictionary-create');
    await waitFor(() => expect(wordsOf(model())).toHaveLength(1));
    expect(h.store.getState().loaded!.issues).toEqual([]);
    expect(by('naming-rate')).toBeTruthy();
  });
});
