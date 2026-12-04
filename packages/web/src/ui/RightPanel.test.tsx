import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { createMemoryFileSystem } from '@erdmaker/core';
import { createMemoryKeyValueStore } from '../state/kv';
import {
  change,
  example,
  openApp,
  openedApps,
  renderWith,
  tearDownApps,
} from '../testing/app';
import { fakeHandle, setUpController } from '../testing/controller';
import { lines, tinyModel } from '../testing/model-text';
import { RightPanel } from './right/RightPanel';

afterEach(tearDownApps);

/** The text of each cell of the attribute table's row `id`. */
const cells = (id: string) =>
  [...screen.getByTestId(`attr-row-${id}`).querySelectorAll('td')].map(
    (cell) => cell.textContent,
  );

const rowIds = () =>
  [...screen.getByTestId('attr-table').querySelectorAll('tbody tr')].map(
    (row) => row.getAttribute('data-testid'),
  );

async function withOrder() {
  const h = await openApp();
  renderWith(h, <RightPanel />);
  change(() => h.store.getState().revealEntity('order'));
  return h;
}

describe('오른쪽 패널', () => {
  test('two tabs in a tablist; the attributes tab first; nothing chosen says so', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    const tabs = within(screen.getByRole('tablist')).getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('data-testid'))).toEqual([
      'panel-tab-attributes',
      'panel-tab-issues',
    ]);
    expect(tabs.map((tab) => tab.textContent)).toEqual(['속성', '검증']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('entity-empty').textContent).toBe(
      '엔터티를 고르면 속성이 보인다',
    );
    fireEvent.click(screen.getByTestId('panel-tab-issues'));
    expect(h.store.getState().rightTab).toBe('issues');
    expect(screen.getByTestId('issue-empty')).toBeTruthy();
    expect(screen.queryByTestId('entity-empty')).toBeNull();
  });

  test('the head of order: names, ID, scope, definition and the link of its area', async () => {
    await withOrder();
    const header = screen.getByTestId('entity-header');
    expect(header.querySelector('h2')?.textContent).toBe('주문');
    const facts = [...header.querySelectorAll('dt')].map((dt) => [
      dt.textContent,
      dt.nextElementSibling?.textContent,
    ]);
    expect(facts).toEqual([
      ['물리명', 'ORDERS'],
      ['ID', 'order'],
      ['범위', '논리·물리'],
      ['정의', '고객이 한 번에 결제하는 상품 묶음.'],
    ]);
    expect(
      [...header.querySelectorAll('[data-testid^="entity-area-link-"]')].map(
        (link) => [link.getAttribute('data-testid'), link.textContent],
      ),
    ).toEqual([['entity-area-link-sales', '주문']]);
  });

  test('an entity in two areas links both in tree order (address: 고객, then 주문)', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'address' }));
    expect(
      [...document.querySelectorAll('[data-testid^="entity-area-link-"]')].map(
        (link) => link.getAttribute('data-testid'),
      ),
    ).toEqual(['entity-area-link-party', 'entity-area-link-sales']);
  });

  test('the table of order: its seven attributes in file order under six column heads', async () => {
    await withOrder();
    const heads = [
      ...screen.getByTestId('attr-table').querySelectorAll('thead th'),
    ];
    expect(heads.map((th) => th.textContent)).toEqual([
      '키',
      '논리명',
      '물리명',
      '타입',
      'NULL',
      '정의',
    ]);
    expect(heads.every((th) => th.getAttribute('scope') === 'col')).toBe(true);
    expect(rowIds()).toEqual([
      'attr-row-ord_no',
      'attr-row-cust_no',
      'attr-row-ship_addr_no',
      'attr-row-bill_addr_no',
      'attr-row-ord_dtm',
      'attr-row-total_amt',
      'attr-row-created_at',
    ]);
  });

  test('the cells: key marks, names, the two type lines, N for NOT NULL, definition', async () => {
    await withOrder();
    // The domain 번호 has a PostgreSQL type, the model's first target.
    expect(cells('ord_no')).toEqual([
      'PK',
      '주문번호',
      'ORD_NO',
      '번호bigint',
      'N',
      '',
    ]);
    expect(cells('cust_no')).toEqual([
      'FK',
      '고객번호',
      'CUST_NO',
      '번호bigint',
      'N',
      '',
    ]);
    expect(cells('bill_addr_no')).toEqual([
      'FK',
      '청구주소번호',
      'BILL_ADDR_NO',
      '번호bigint',
      '',
      '',
    ]);
    // 일시 has no physical type: one line.
    expect(cells('ord_dtm')).toEqual([
      '',
      '주문일시',
      'ORD_DTM',
      '일시',
      'N',
      '',
    ]);
    const type = screen
      .getByTestId('attr-row-ord_no')
      .querySelectorAll('.attr-type span');
    expect([...type].map((span) => span.textContent)).toEqual([
      '번호',
      'bigint',
    ]);
  });

  test('one-sided attributes carry 논리 and 물리; a logical-only one has no physical name', async () => {
    await withOrder();
    expect(cells('total_amt')).toEqual([
      '',
      '주문총액논리',
      '',
      '금액',
      '',
      '주문항목 금액의 합. 논리 모델에만 두는 파생 속성.',
    ]);
    expect(cells('created_at')).toEqual([
      '',
      '생성일시물리',
      'CREATED_AT',
      '일시',
      'N',
      '',
    ]);
  });

  test('FR-15: an attribute without scope takes its entity scope for the badge', async () => {
    const files = tinyModel('m', { entities: ['lone', 'phys'] });
    files['entities/lone.yaml'] =
      `scope: logical\n${files['entities/lone.yaml']}`;
    files['entities/phys.yaml'] =
      `scope: physical\n${files['entities/phys.yaml']}`;
    const h = await openApp(files);
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'lone' }));
    expect(cells('lone_no').slice(1, 3)).toEqual(['lone no논리', '']);
    change(() => h.store.getState().select({ entity: 'phys' }));
    expect(cells('phys_no').slice(1, 3)).toEqual(['phys no물리', 'phys_no']);
  });

  test('the table ignores the names setting and the level: all seven stay', async () => {
    const h = await withOrder();
    const before = rowIds().map((id) => cells(id!.slice('attr-row-'.length)));
    change(() => {
      h.store.getState().setNames('physical');
      h.store.getState().setLevel('key');
    });
    expect(rowIds()).toHaveLength(7);
    expect(rowIds().map((id) => cells(id!.slice('attr-row-'.length)))).toEqual(
      before,
    );
  });

  test('PK FK on a migrated key part; AK for an alternate key', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'order_item' }));
    expect(cells('ord_no')[0]).toBe('PK FK');
    change(() => h.store.getState().select({ entity: 'tag' }));
    expect(cells('tag_no')[0]).toBe('PK');
    expect(cells('tag_nm')[0]).toBe('AK');
  });

  test('the key list: the inversion key of order, the alternate key of tag, none for address', async () => {
    const h = await withOrder();
    const lines = () =>
      [...screen.getByTestId('key-list').querySelectorAll('li')].map((li) =>
        [...li.querySelectorAll('span')].map((s) => s.textContent),
      );
    expect(lines()).toEqual([['IE', 'ie_ord_dtm', '고객번호, 주문일시']]);
    change(() => h.store.getState().select({ entity: 'tag' }));
    expect(lines()).toEqual([['AK', 'ak_tag_nm', '태그명']]);
    change(() => h.store.getState().select({ entity: 'address' }));
    expect(screen.queryByTestId('key-list')).toBeNull();
  });

  test('the relationship list of order: role, kind, the other entity and the verb phrase', async () => {
    const h = await withOrder();
    const model = h.store.getState().loaded!.model;
    const ids = model.relationships
      .map((item) => item.data)
      .filter((data) => data.parent === 'order' || data.child === 'order')
      .map((data) => `relationship-row-${data.id}`);
    const rows = [
      ...screen.getByTestId('relationship-list').querySelectorAll('li'),
    ];
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual(ids);
    const text = (id: string) =>
      [
        ...screen
          .getByTestId(`relationship-row-${id}`)
          .querySelectorAll('span, button'),
      ].map((part) => part.textContent);
    expect(text('customer_places_order')).toEqual([
      '자식',
      '비식별',
      '고객',
      '주문된다',
    ]);
    expect(text('order_ships_to')).toEqual([
      '자식',
      '비식별',
      '주소',
      '배송된다',
    ]);
    expect(text('order_contains_item')).toEqual([
      '부모',
      '식별',
      '주문항목',
      '포함한다',
    ]);
  });

  test('a recursive relationship is one row with the entity itself', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'category' }));
    const row = screen.getByTestId('relationship-row-category_has_subcategory');
    expect(
      [...row.querySelectorAll('span, button')].map((p) => p.textContent),
    ).toEqual(['재귀', '비식별', '카테고리', '하위로 둔다']);
  });

  test('the other entity of a relationship row reveals it (FR-14)', async () => {
    const h = await withOrder();
    const row = screen.getByTestId('relationship-row-order_contains_item');
    fireEvent.click(within(row).getByRole('button'));
    const state = h.store.getState();
    expect(state.selection).toEqual({ entity: 'order_item' });
    expect(state.activeTab).toBe('sales');
    expect(state.focus?.entity).toBe('order_item');
  });

  test('an area link reveals the entity in that area’s tab', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    change(() => {
      h.store.getState().openTab('sales');
      h.store.getState().select({ entity: 'category' });
    });
    fireEvent.click(screen.getByTestId('entity-area-link-catalog'));
    const state = h.store.getState();
    expect(state.activeTab).toBe('catalog');
    expect(state.selection).toEqual({ entity: 'category' });
    expect(state.focus?.entity).toBe('category');
  });

  test('the chosen attribute’s row is highlighted', async () => {
    const h = await withOrder();
    change(() =>
      h.store.getState().select({ entity: 'order', attribute: 'cust_no' }),
    );
    expect(
      screen.getByTestId('attr-row-cust_no').getAttribute('data-highlighted'),
    ).toBe('true');
    expect(
      screen.getByTestId('attr-row-ord_no').getAttribute('data-highlighted'),
    ).toBe('false');
  });

  test('the divider: a separator moved 16px by the arrow keys within 320~720, and remembered', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    const divider = screen.getByTestId('right-panel-resizer');
    expect(divider.getAttribute('role')).toBe('separator');
    expect(divider.getAttribute('aria-valuenow')).toBe('420');
    fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    expect(h.store.getState().rightPanelWidth).toBe(436);
    expect(screen.getByTestId('right-panel').style.width).toBe('436px');
    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    expect(h.store.getState().rightPanelWidth).toBe(404);
    for (let k = 0; k < 30; k += 1) {
      fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    }
    expect(h.store.getState().rightPanelWidth).toBe(720);
    for (let k = 0; k < 40; k += 1) {
      fireEvent.keyDown(divider, { key: 'ArrowRight' });
    }
    expect(h.store.getState().rightPanelWidth).toBe(320);
    await h.settle();
    const last = h.puts.filter((put) => put.key === 'state').at(-1);
    expect(last?.value).toMatchObject({ rightPanelWidth: 320 });
  });

  test('dragging the divider left widens the panel', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    const divider = screen.getByTestId('right-panel-resizer');
    divider.setPointerCapture = () => undefined;
    fireEvent.pointerDown(divider, { clientX: 800, pointerId: 1 });
    fireEvent.pointerMove(divider, { clientX: 700, pointerId: 1 });
    fireEvent.pointerUp(divider, { clientX: 700, pointerId: 1 });
    expect(h.store.getState().rightPanelWidth).toBe(520);
    fireEvent.pointerMove(divider, { clientX: 100, pointerId: 1 });
    expect(h.store.getState().rightPanelWidth).toBe(520);
  });

  test('P-37: a relationship whose other entity is not in the model has no row', async () => {
    const files = example();
    delete files['entities/tag.yaml'];
    const h = await openApp(files);
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'product' }));
    const rows = [
      ...screen.getByTestId('relationship-list').querySelectorAll('li'),
    ].map((row) => row.getAttribute('data-testid'));
    // product_has_tag (product → tag) is still in the model, its child gone.
    const model = h.store.getState().loaded!.model;
    expect(
      model.relationships.some((item) => item.data.id === 'product_has_tag'),
    ).toBe(true);
    expect(rows).not.toContain('relationship-row-product_has_tag');
    expect(rows).toContain('relationship-row-product_tag_product');
  });

  test('P-38: area links follow the tree order, not the order of the area files', async () => {
    const files = tinyModel('m', { entities: ['one'] });
    // In file (and ID) order a comes first; b has an order, so the tree lists it first.
    files['subject-areas/a.yaml'] = lines(
      'id: a',
      'name: 가',
      'entities:',
      '  - one',
    );
    files['subject-areas/b.yaml'] = lines(
      'id: b',
      'name: 나',
      'order: 1',
      'entities:',
      '  - one',
    );
    const h = await openApp(files);
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'one' }));
    expect(
      [...document.querySelectorAll('[data-testid^="entity-area-link-"]')].map(
        (link) => [link.getAttribute('data-testid'), link.textContent],
      ),
    ).toEqual([
      ['entity-area-link-b', '나'],
      ['entity-area-link-a', '가'],
    ]);
  });

  test('P-44: a remembered width out of 320~720 is cut to the range when the folder opens again', async () => {
    const kv = createMemoryKeyValueStore();
    const root = fakeHandle('shop');
    const fs = createMemoryFileSystem(example());
    for (const [width, expected] of [
      [900, 720],
      [100, 320],
    ]) {
      const first = setUpController({ kv });
      openedApps.push(first);
      first.adapters.set(root, fs);
      await first.openPicked(root);
      first.store.setState({ rightPanelWidth: width });
      await first.settle();
      const second = setUpController({ kv });
      openedApps.push(second);
      second.adapters.set(root, fs);
      await second.openPicked(root);
      expect(second.store.getState().rightPanelWidth).toBe(expected);
      const { unmount } = renderWith(second, <RightPanel />);
      expect(
        screen.getByTestId('right-panel-resizer').getAttribute('aria-valuenow'),
      ).toBe(String(expected));
      unmount();
    }
  });

  test('the panel tabs move with the arrow keys: ArrowRight to 검증, ArrowLeft back', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    fireEvent.keyDown(screen.getByTestId('panel-tab-attributes'), {
      key: 'ArrowRight',
    });
    expect(h.store.getState().rightTab).toBe('issues');
    expect(
      screen.getByTestId('panel-tab-issues').getAttribute('aria-selected'),
    ).toBe('true');
    expect(document.activeElement).toBe(screen.getByTestId('panel-tab-issues'));
    fireEvent.keyDown(screen.getByTestId('panel-tab-issues'), {
      key: 'ArrowLeft',
    });
    expect(h.store.getState().rightTab).toBe('attributes');
    expect(document.activeElement).toBe(
      screen.getByTestId('panel-tab-attributes'),
    );
  });
});
