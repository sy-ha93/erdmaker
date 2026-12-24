import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import type { Issue } from '@erdmaker/core';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
import type { Harness } from '../testing/controller';
import { relationshipOf } from '../view/relationship-edit';
import { relate } from './relate';
import { RightPanel } from './right/RightPanel';

afterEach(tearDownApps);

const executes = (h: Harness) =>
  h.controller.commands().filter((entry) => entry.kind === 'execute');
const rel = (h: Harness, id: string) =>
  relationshipOf(h.store.getState().loaded?.model, id);
const attributes = (h: Harness, entity: string) =>
  h.store
    .getState()
    .loaded!.model.entities.find((item) => item.data.id === entity)!.data
    .attributes;

async function doing(h: Harness, work: () => void) {
  await act(async () => {
    work();
    await Promise.resolve();
  });
  await act(() => h.settle());
}
const click = (h: Harness, id: string) =>
  doing(h, () => fireEvent.click(screen.getByTestId(id)));
const pick = (h: Harness, id: string, value: string) =>
  doing(h, () =>
    fireEvent.change(screen.getByTestId(id), { target: { value } }),
  );
const value = (id: string) =>
  (screen.getByTestId(id) as HTMLInputElement | HTMLSelectElement).value;

async function panel() {
  const h = await openApp();
  renderWith(h, <RightPanel />);
  return h;
}
async function withForm(id: string) {
  const h = await panel();
  change(() => h.store.getState().revealRelationship(id));
  return h;
}

describe('관계 고르기와 드러내기 (F11)', () => {
  test('편집 in the list opens the form and lets go of the entity; an entity chosen closes it', async () => {
    const h = await panel();
    change(() => h.store.getState().revealEntity('order'));
    await click(h, 'relationship-edit-order_ships_to');
    expect(screen.getByTestId('relationship-id').textContent).toBe(
      'order_ships_to',
    );
    expect(h.store.getState().selection).toBeNull();
    await click(h, 'relationship-parent');
    expect(h.store.getState()).toMatchObject({
      selection: { entity: 'address' },
      relationship: null,
    });
    expect(screen.queryByTestId('relationship-form')).toBeNull();
  });

  test('revealing opens a tab that draws the line, turns the names and drops the filter', async () => {
    const h = await panel();
    change(() => {
      h.store.getState().openTab('party');
      h.store.getState().setNames('physical');
      h.store.getState().revealRelationship('product_has_tag');
    });
    // A logical-only relationship of the catalog.
    expect(h.store.getState()).toMatchObject({
      activeTab: 'catalog',
      names: 'logical',
      relationship: 'product_has_tag',
    });
  });

  test('the chosen relationship is let go when its tab goes, and when it is deleted', async () => {
    const h = await withForm('order_contains_item');
    change(() => h.store.getState().openTab('party'));
    expect(h.store.getState().relationship).toBeNull();
    change(() => h.store.getState().revealRelationship('order_contains_item'));
    await click(h, 'relationship-delete');
    expect(rel(h, 'order_contains_item')).toBeUndefined();
    expect(h.store.getState().relationship).toBeNull();
    expect(attributes(h, 'order_item').some((a) => a.id === 'ord_no')).toBe(
      false,
    );
    await doing(h, () => void h.store.getState().undo());
    expect(attributes(h, 'order_item').some((a) => a.id === 'ord_no')).toBe(
      true,
    );
  });
});

describe('관계 그리기 (F11)', () => {
  test('at once with one command; the FK is in the child; one undo takes it away', async () => {
    const h = await panel();
    await doing(h, () => relate(h.store.getState(), 'tag', 'order'));
    expect(executes(h)).toHaveLength(1);
    expect(attributes(h, 'order').some((a) => a.id === 'tag_no')).toBe(true);
    expect(h.store.getState().selection).toBeNull();
    await doing(h, () => void h.store.getState().undo());
    expect(attributes(h, 'order').some((a) => a.id === 'tag_no')).toBe(false);
  });

  test('to itself: the dialog asks first, with a name filled in; blank is refused; 취소 runs nothing', async () => {
    const h = await panel();
    change(() => relate(h.store.getState(), 'tag', 'tag'));
    expect(executes(h)).toHaveLength(0);
    expect(value('rolename-tag_no-name')).toBe('상위태그번호');
    await pick(h, 'rolename-tag_no-name', ' ');
    await click(h, 'dialog-rolenames-ok');
    expect(screen.getByRole('alert').textContent).toBe(
      '논리명은 비울 수 없습니다',
    );
    await click(h, 'dialog-rolenames-cancel');
    expect(screen.queryByTestId('dialog-rolenames')).toBeNull();
    expect(executes(h)).toHaveLength(0);

    change(() => relate(h.store.getState(), 'tag', 'tag'));
    await pick(h, 'rolename-tag_no-name', '윗태그번호');
    await click(h, 'dialog-rolenames-ok');
    expect(screen.queryByTestId('dialog-rolenames')).toBeNull();
    expect(attributes(h, 'tag').some((a) => a.name === '윗태그번호')).toBe(
      true,
    );
  });

  test('a parent with no PK: the toast, no command', async () => {
    const h = await panel();
    await doing(
      h,
      () =>
        void h.store
          .getState()
          .execute({ type: 'entity.create', id: 'memo', name: '메모' }),
    );
    const before = executes(h).length;
    change(() => relate(h.store.getState(), 'memo', 'order'));
    expect(h.store.getState().toast?.message).toContain('PK가 없어');
    expect(executes(h)).toHaveLength(before);
  });

  test('by keyboard: the child chosen in the list’s last row', async () => {
    const h = await panel();
    change(() => h.store.getState().revealEntity('tag'));
    await click(h, 'relationship-new-create');
    expect(executes(h)).toHaveLength(0);
    await pick(h, 'relationship-new-child', 'product');
    await click(h, 'relationship-new-create');
    expect(attributes(h, 'product').some((a) => a.id === 'tag_no')).toBe(true);
  });
});

describe('관계 폼 (F11)', () => {
  test('식별 ↔ 비식별 in one command each; 식별 locks the parent’s side', async () => {
    const h = await withForm('customer_has_address');
    await pick(h, 'rel-field-kind', 'identifying');
    expect(rel(h, 'customer_has_address')?.kind).toBe('identifying');
    expect(
      screen
        .getByTestId('rel-field-parent-cardinality')
        .getAttribute('aria-disabled'),
    ).toBe('true');
    await pick(h, 'rel-field-kind', 'non-identifying');
    expect(executes(h)).toHaveLength(2);
  });

  test('다대다 shows no cardinality, key or actions', async () => {
    await withForm('product_has_tag');
    for (const id of [
      'rel-field-parent-cardinality',
      'rel-field-parent-key',
      'rel-field-on-delete',
      'rel-field-physical-name',
    ]) {
      expect(screen.queryByTestId(id), id).toBeNull();
    }
    expect(value('rel-field-kind')).toBe('many-to-many');
  });

  test('a second relationship between the same two shares the FK; 따로 두기 gives it its own', async () => {
    const h = await panel();
    await doing(h, () => relate(h.store.getState(), 'customer', 'order'));
    const made = h.store.getState().relationship!;
    const shared = () =>
      attributes(h, 'order').filter((a) =>
        a.migratedFrom?.some((from) => from.relationship === made),
      );
    expect(shared().map((a) => a.migratedFrom?.length)).toEqual([2]);
    await click(h, 'rel-rolename-cust_no-split');
    expect(value('rolename-cust_no-name')).toBe('고객번호2');
    await pick(h, 'rolename-cust_no-name', '추천고객번호');
    await click(h, 'dialog-rolenames-ok');
    expect(
      shared().map((a) => [a.name, a.physical?.name, a.migratedFrom?.length]),
    ).toEqual([['추천고객번호', 'CUST_NO_2', 1]]);
    expect(screen.queryByTestId('rel-rolename-cust_no-split')).toBeNull();
  });

  test('an entity only logical: the relationship is only logical too', async () => {
    const h = await panel();
    await doing(h, () => {
      void h.store.getState().execute({
        type: 'batch',
        commands: [
          {
            type: 'entity.create',
            id: 'idea',
            name: '구상',
            scope: 'logical',
          },
        ],
      });
    });
    await doing(h, () => relate(h.store.getState(), 'customer', 'idea'));
    const made = h.store.getState().relationship;
    expect(
      h.store
        .getState()
        .loaded!.model.relationships.find(({ data }) => data.id === made)?.data
        .scope,
    ).toBe('logical');
  });

  test('a rolename typed and cleared', async () => {
    const h = await withForm('customer_places_order');
    const cell = screen.getByTestId('rel-rolename-cust_no');
    await doing(h, () => {
      fireEvent.change(cell, { target: { value: '주문고객번호' } });
      fireEvent.keyDown(cell, { key: 'Enter' });
    });
    const name = () =>
      attributes(h, 'order').find((a) => a.id === 'cust_no')?.name;
    expect(name()).toBe('주문고객번호');
    await click(h, 'rel-rolename-cust_no-clear');
    expect(name()).toBe('고객번호');
    expect(screen.queryByTestId('rel-rolename-cust_no-clear')).toBeNull();
  });
});

describe('검증 탭에서 가기 (F11)', () => {
  const issue = (file: string, path = ''): Issue => ({
    rule: 'R02',
    severity: 'error',
    file,
    path,
    message: file,
  });

  test('an entity, its attribute, a relationship, a tab; a file with none is no button; the tab stays', async () => {
    const h = await panel();
    change(() => {
      h.store.setState({
        loaded: {
          ...h.store.getState().loaded!,
          issues: [
            issue('entities/order_item.yaml', '/attributes/0/domain'),
            issue('relationships/order_ships_to.yaml'),
            issue('layouts/catalog.json'),
            issue('model.yaml'),
          ],
        },
      });
      h.store.getState().setRightTab('issues');
    });
    await click(h, 'issue-row-0-go');
    expect(h.store.getState()).toMatchObject({
      selection: { entity: 'order_item', attribute: 'ord_no' },
      focus: { entity: 'order_item' },
    });
    await click(h, 'issue-row-1-go');
    expect(h.store.getState()).toMatchObject({
      selection: null,
      relationship: 'order_ships_to',
    });
    await click(h, 'issue-row-2-go');
    expect(h.store.getState().activeTab).toBe('catalog');
    expect(screen.queryByTestId('issue-row-3-go')).toBeNull();
    expect(h.store.getState().rightTab).toBe('issues');
  });
});
