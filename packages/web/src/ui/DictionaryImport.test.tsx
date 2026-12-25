import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { example, openApp, renderWith, tearDownApps } from '../testing/app';
import { wordsOf } from '../view/dictionary';
import { App } from './App';

vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);

const by = (id: string) => screen.getByTestId(id);
const click = (id: string) => fireEvent.click(by(id));
const pick = (id: string, value: string) =>
  fireEvent.change(by(id), { target: { value } });

async function opened() {
  const h = await openApp(example());
  renderWith(h, <App store={h.store} />);
  click('left-tab-dictionary');
  click('dictionary-import');
  return h;
}
const give = (name: string, text: string) =>
  fireEvent.change(by('import-input'), {
    target: { files: [new File([text], name)] },
  });

describe('사전 주고받기 (dictionary-import FR-05)', () => {
  test('a company form: a column chosen, then one edit that undo takes back', async () => {
    const h = await opened();
    give('words.csv', '우리 회사 단어\n단어명,줄임말\n고객,CSTM\n상품,PRD\n');
    await waitFor(() => by('import-counts'));
    expect((by('import-word-head') as HTMLInputElement).value).toBe('2');
    expect((by('import-term-sheet') as HTMLSelectElement).value).toBe('');
    expect(by('import-counts').textContent).toContain(
      '추가 1 · 고침 0 · 같음 1',
    );
    expect(by('import-word-more').textContent).toContain(
      '쓰지 않는 열: 줄임말',
    );
    pick('import-word-abbreviation', '1');
    expect(by('import-counts').textContent).toContain('건너뜀 1');
    click('import-overwrite');
    expect(by('import-counts').textContent).toContain('추가 1 · 고침 1');
    expect(by('import-rows').textContent).toContain('words.csv 4행');

    const words = () => wordsOf(h.store.getState().loaded!.model);
    const before = words();
    click('import-apply');
    await waitFor(() =>
      expect(screen.queryByTestId('dialog-dictionary')).toBeNull(),
    );
    expect(words().map(({ abbreviation }) => abbreviation)).toEqual([
      'CSTM',
      ...before.slice(1).map(({ abbreviation }) => abbreviation),
      'PRD',
    ]);
    await h.store.getState().undo();
    expect(words()).toEqual(before);
  });

  test('a file that cannot be read, and no name column', async () => {
    await opened();
    give('a.csv', '');
    await waitFor(() => by('import-problem'));
    give('b.csv', '가,나\n1,2\n');
    await waitFor(() => by('import-word-sheet'));
    pick('import-word-sheet', '0');
    expect(by('import-word').textContent).toContain('이름이 든 열을 고르세요');
    expect((by('import-apply') as HTMLButtonElement).disabled).toBe(true);
    click('import-close');
    expect(screen.queryByTestId('dialog-dictionary')).toBeNull();
  });
});
