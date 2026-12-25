import {
  createMemoryFileSystem,
  ddlDialects,
  exportDdl,
  loadModel,
} from '@erdmaker/core';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { example, openApp, renderWith, tearDownApps } from '../testing/app';
import { App } from './App';

vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);

/** `docs/specs/ddl-merge.md` FR-04. */

const by = (id: string) => screen.getByTestId(id);
const checked = (label: string) =>
  screen.getByRole<HTMLInputElement>('checkbox', { name: label });

const shopDdl = async () => {
  const { model } = await loadModel(createMemoryFileSystem(example()), '');
  return exportDdl(model, ddlDialects.postgresql).text;
};

async function compareWith(sql: string) {
  const h = await openApp(example());
  renderWith(h, <App store={h.store} />);
  fireEvent.click(by('open-ddl'));
  fireEvent.click(by('ddl-mode-merge'));
  fireEvent.click(by('ddl-dialect-postgresql'));
  fireEvent.change(by('ddl-input'), { target: { value: sql } });
  fireEvent.click(by('merge-compare'));
  return h;
}

describe('DB와 합치기', () => {
  test('the same structure: nothing to take', async () => {
    await compareWith(await shopDdl());
    expect(by('merge-counts').textContent).toContain('같습니다');
    expect(screen.queryByTestId('merge-apply')).toBeNull();
  });

  test('a new column is taken in one step, and undone in one', async () => {
    const sql = `${await shopDdl()}
ALTER TABLE "TAG" ADD COLUMN "COLOR" varchar(7);
CREATE TABLE "COUPON" ("COUPON_NO" integer NOT NULL, CONSTRAINT "COUPON_pk" PRIMARY KEY ("COUPON_NO"));`;
    const h = await compareWith(sql);
    const before = h.store.getState().loaded!.model;
    expect(by('merge-counts').textContent).toContain('다른 것 2 · 고른 것 2');
    expect(by('merge-list').textContent).toContain('varchar(7)');
    // One of them is left.
    fireEvent.click(checked('COUPON의 테이블 COUPON 추가'));
    expect(by('merge-apply').textContent).toContain('1개');
    await act(async () => fireEvent.click(by('merge-apply')));
    await waitFor(() => expect(screen.queryByTestId('dialog-ddl')).toBeNull());
    const after = h.store.getState().loaded!.model;
    expect(after.entities).toHaveLength(before.entities.length);
    expect(
      after.entities
        .flatMap(({ data }) => data.attributes)
        .some(({ physical }) => physical?.name === 'COLOR'),
    ).toBe(true);
    await act(async () => {
      await h.store.getState().undo();
    });
    expect(h.store.getState().loaded!.model.entities).toEqual(before.entities);
  });

  test('what an item needs goes with it, both ways', async () => {
    await compareWith(`${await shopDdl()}
CREATE TABLE "COUPON" ("COUPON_NO" integer NOT NULL, "TAG_NO" integer, CONSTRAINT "COUPON_pk" PRIMARY KEY ("COUPON_NO"));
ALTER TABLE "COUPON" ADD CONSTRAINT "COUPON_fk" FOREIGN KEY ("TAG_NO") REFERENCES "TAG" ("TAG_NO");`);
    const table = checked('COUPON의 테이블 COUPON 추가');
    const fk = checked('COUPON의 외래 키 COUPON_fk 추가');
    expect([table.checked, fk.checked]).toEqual([true, true]);
    fireEvent.click(table);
    expect([table.checked, fk.checked]).toEqual([false, false]);
    fireEvent.click(fk);
    expect([table.checked, fk.checked]).toEqual([true, true]);
    fireEvent.click(by('merge-none'));
    expect(by('merge-apply')).toHaveProperty('disabled', true);
  });

  test('a column with another name is asked about', async () => {
    const sql = (await shopDdl()).replaceAll('"TAG_NM"', '"TAG_TITLE"');
    const h = await compareWith(sql);
    expect(by('merge-renames').textContent).toContain('TAG_NM → TAG_TITLE');
    expect(checked('TAG의 컬럼 TAG_NM 삭제').checked).toBe(false);
    fireEvent.click(by('merge-rename-0'));
    expect(by('merge-counts').textContent).toContain('다른 것 1');
    await act(async () => fireEvent.click(by('merge-apply')));
    await waitFor(() => expect(screen.queryByTestId('dialog-ddl')).toBeNull());
    const tag = h.store
      .getState()
      .loaded!.model.entities.find(({ data }) => data.id === 'tag')!.data;
    expect(tag.attributes.map(({ physical }) => physical?.name)).toContain(
      'TAG_TITLE',
    );
  });

  test('a DDL without a table says so', async () => {
    await compareWith('SELECT 1;');
    expect(by('dialog-ddl').textContent).toContain('비교할 수 없습니다');
    expect(by('ddl-issues')).toBeTruthy();
  });
});
