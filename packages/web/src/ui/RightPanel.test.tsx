import {
  act,
  createEvent,
  fireEvent,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { createMemoryFileSystem, type Command } from '@erdmaker/core';
import { createMemoryKeyValueStore } from '../state/kv';
import {
  change,
  example,
  openApp,
  openedApps,
  renderWith,
  tearDownApps,
} from '../testing/app';
import {
  fakeHandle,
  setUpController,
  type Harness,
} from '../testing/controller';
import { lines, replaceIn, tinyModel } from '../testing/model-text';
import {
  attributeFieldCommand,
  attributeNameCommand,
} from '../view/edit-commands';
import { ALL_TAB } from '../state/tabs';
import { newEntityCommand } from '../view/new-entity';
import { buildView } from '../view/view';
import { EditableCell } from './right/EditableCell';
import { RightPanel } from './right/RightPanel';
import { TopBar } from './TopBar';
import { DEFAULT_WINDOW_WIDTH, setWindowWidth } from '../testing/viewport';
import { useApp } from './store-context';

afterEach(tearDownApps);
afterEach(() => setWindowWidth(DEFAULT_WINDOW_WIDTH));

const rowIds = () =>
  [...screen.getByTestId('attr-table').querySelectorAll('tbody tr')].map(
    (row) => row.getAttribute('data-testid'),
  );

/** What the row `id` of the attribute table shows. */
function row(id: string) {
  const at = (part: string) => screen.getByTestId(`attr-row-${id}-${part}`);
  const name = at('name');
  return {
    pk: (at('pk') as HTMLInputElement).checked,
    // The key badges besides the PK check (단계 5 리뷰 1회차), by spaces.
    marks: [
      ...screen
        .getByTestId(`attr-row-${id}`)
        .querySelectorAll('td.attr-key .key-badge'),
    ]
      .map((badge) => badge.textContent)
      .join(' '),
    name:
      name.querySelector('.editable-placeholder') === null
        ? name.textContent
        : '',
    other:
      screen.getByTestId(`attr-row-${id}`).querySelector('.attr-other-name')
        ?.textContent ?? '',
    type: [...at('type').querySelectorAll('span')].map(
      (span) => span.textContent,
    ),
    notNull: (at('notnull') as HTMLInputElement).checked,
  };
}

/** The row's scope badge, or `''`. */
const mark = (id: string) =>
  screen.getByTestId(`attr-row-${id}`).querySelector('.scope-mark')
    ?.textContent ?? '';

async function withOrder() {
  const h = await openApp();
  renderWith(h, <RightPanel />);
  change(() => h.store.getState().revealEntity('order'));
  return h;
}

describe('오른쪽 패널', () => {
  test('three tabs in a tablist; the attributes tab first; nothing chosen says so', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    const tabs = within(screen.getByRole('tablist')).getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('data-testid'))).toEqual([
      'panel-tab-attributes',
      'panel-tab-issues',
      'panel-tab-chat',
    ]);
    expect(tabs.map((tab) => tab.textContent)).toEqual(['속성', '검증', 'AI']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('entity-empty').textContent).toBe(
      '엔터티를 고르면 속성이 보인다',
    );
    fireEvent.click(screen.getByTestId('panel-tab-issues'));
    expect(h.store.getState().rightTab).toBe('issues');
    expect(screen.getByTestId('issue-empty')).toBeTruthy();
    expect(screen.queryByTestId('entity-empty')).toBeNull();
  });

  test('F10 FR-14: the entity form of order: its head, its fields and its member area’s link', async () => {
    await withOrder();
    const form = screen.getByTestId('entity-form');
    const header = within(form).getByTestId('entity-header');
    expect(header.querySelector('h2')?.textContent).toBe('주문');
    expect(within(header).getByTestId('entity-id').textContent).toBe('order');
    const value = (field: string) =>
      (
        screen.getByTestId(`entity-field-${field}`) as
          HTMLInputElement | HTMLSelectElement
      ).value;
    expect(
      ['name', 'physical-name', 'schema', 'scope', 'definition', 'note'].map(
        value,
      ),
    ).toEqual([
      '주문',
      'ORDERS',
      '',
      'both',
      '고객이 한 번에 결제하는 상품 묶음.',
      '',
    ]);
    expect(
      [...form.querySelectorAll('[data-testid^="entity-area-link-"]')].map(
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

  test('FR-13: the table of order: its seven attributes in file order under 키·이름·타입·NOT NULL·순서', async () => {
    await withOrder();
    const heads = [
      ...screen.getByTestId('attr-table').querySelectorAll('thead th'),
    ];
    /** A head's name: its text without what is hidden from assistive technology. */
    const named = (th: Element) => {
      const copy = th.cloneNode(true) as Element;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
      return copy.textContent;
    };
    expect(heads.map(named)).toEqual([
      '키',
      '이름',
      '타입',
      'NOT NULL',
      '순서',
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

  test('FR-13: the cells: PK check and marks, the name and the other name, the two type lines, NOT NULL', async () => {
    await withOrder();
    // The domain 번호 has a PostgreSQL type, the model's first target.
    expect(row('ord_no')).toEqual({
      pk: true,
      marks: '',
      name: '주문번호',
      other: 'ORD_NO',
      type: ['번호', 'bigint'],
      notNull: true,
    });
    expect(row('cust_no')).toEqual({
      pk: false,
      marks: 'FK',
      name: '고객번호',
      other: 'CUST_NO',
      type: ['번호', 'bigint'],
      notNull: true,
    });
    expect(row('bill_addr_no')).toMatchObject({
      marks: 'FK',
      name: '청구주소번호',
      notNull: false,
    });
    // 일시 has no physical type: one line.
    expect(row('ord_dtm')).toEqual({
      pk: false,
      marks: '',
      name: '주문일시',
      other: 'ORD_DTM',
      type: ['일시'],
      notNull: true,
    });
  });

  test('one-sided attributes carry 논리 and 물리; a logical-only one has no other name', async () => {
    await withOrder();
    expect(row('total_amt')).toMatchObject({
      name: '주문총액',
      other: '',
      // 금액 has no physical type of its own: one line.
      type: ['금액'],
    });
    expect(mark('total_amt')).toBe('논리');
    expect(row('created_at')).toMatchObject({
      name: '생성일시',
      other: 'CREATED_AT',
    });
    expect(mark('created_at')).toBe('물리');
    expect(mark('ord_no')).toBe('');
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
    expect([
      row('lone_no').name,
      row('lone_no').other,
      mark('lone_no'),
    ]).toEqual(['lone no', '', '논리']);
    change(() => h.store.getState().select({ entity: 'phys' }));
    expect([
      row('phys_no').name,
      row('phys_no').other,
      mark('phys_no'),
    ]).toEqual(['phys no', 'phys_no', '물리']);
  });

  test('FR-13: the name cell follows the names setting; the level leaves all seven rows', async () => {
    const h = await withOrder();
    change(() => {
      h.store.getState().setNames('physical');
      h.store.getState().setLevel('key');
    });
    expect(rowIds()).toHaveLength(7);
    expect(row('ord_dtm')).toMatchObject({
      name: 'ORD_DTM',
      other: '주문일시',
    });
    // No physical name: the cell is blank with the ID as its placeholder.
    expect(row('total_amt')).toMatchObject({ name: '', other: '주문총액' });
    expect(screen.getByTestId('attr-row-total_amt-name').textContent).toBe(
      'total_amt',
    );
    expect(
      screen
        .getByTestId('attr-row-total_amt-name')
        .querySelector('.editable-placeholder'),
    ).not.toBeNull();
  });

  test('PK and FK on a migrated key part; AK for an alternate key', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'order_item' }));
    expect(row('ord_no')).toMatchObject({ pk: true, marks: 'FK' });
    change(() => h.store.getState().select({ entity: 'tag' }));
    expect(row('tag_no')).toMatchObject({ pk: true, marks: '' });
    expect(row('tag_nm')).toMatchObject({ pk: false, marks: 'AK' });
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
      '편집',
    ]);
    expect(text('order_ships_to')).toEqual([
      '자식',
      '비식별',
      '주소',
      '배송된다',
      '편집',
    ]);
    expect(text('order_contains_item')).toEqual([
      '부모',
      '식별',
      '주문항목',
      '포함한다',
      '편집',
    ]);
  });

  test('a recursive relationship is one row with the entity itself', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'category' }));
    const row = screen.getByTestId('relationship-row-category_has_subcategory');
    expect(
      [...row.querySelectorAll('span, button')].map((p) => p.textContent),
    ).toEqual(['재귀', '비식별', '카테고리', '하위로 둔다', '편집']);
  });

  test('the other entity of a relationship row reveals it (FR-14)', async () => {
    const h = await withOrder();
    const row = screen.getByTestId('relationship-row-order_contains_item');
    fireEvent.click(within(row).getByRole('button', { name: '주문항목' }));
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
    // A window wide enough for 720 beside the left panel and a 360px canvas.
    setWindowWidth(1440);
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

  test('단계 4 리뷰 3회차: a narrow window draws the panel at most window − 300 − 360 − its 1px border (not under 320), keeps the remembered width, and follows a resize', async () => {
    setWindowWidth(1440);
    const h = await openApp();
    renderWith(h, <RightPanel />);
    const divider = screen.getByTestId('right-panel-resizer');
    const panel = () => screen.getByTestId('right-panel').style.width;
    change(() => h.store.setState({ rightPanelWidth: 720 }));
    expect(panel()).toBe('720px');
    expect(divider.getAttribute('aria-valuemax')).toBe('720');
    // 1024 − 300 − 360 − 1 = 363.
    setWindowWidth(1024);
    expect(panel()).toBe('363px');
    expect(divider.getAttribute('aria-valuemax')).toBe('363');
    expect(divider.getAttribute('aria-valuenow')).toBe('363');
    // Remembered as it was: cut only when drawn.
    expect(h.store.getState().rightPanelWidth).toBe(720);
    // Left at the drawn most changes nothing; right narrows from what is drawn.
    fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    expect(h.store.getState().rightPanelWidth).toBe(720);
    expect(panel()).toBe('363px');
    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    expect(h.store.getState().rightPanelWidth).toBe(347);
    expect(panel()).toBe('347px');
    for (let k = 0; k < 10; k += 1) {
      fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    }
    expect(h.store.getState().rightPanelWidth).toBe(363);
    // A drag past the most stops there too.
    divider.setPointerCapture = () => undefined;
    fireEvent.pointerDown(divider, { clientX: 600, pointerId: 1 });
    fireEvent.pointerMove(divider, { clientX: 100, pointerId: 1 });
    fireEvent.pointerUp(divider, { clientX: 100, pointerId: 1 });
    expect(h.store.getState().rightPanelWidth).toBe(363);
    // Never under 320, however narrow the window.
    setWindowWidth(800);
    expect(panel()).toBe('320px');
    expect(divider.getAttribute('aria-valuemax')).toBe('320');
    // Wide again: the remembered width comes back whole.
    change(() => h.store.setState({ rightPanelWidth: 720 }));
    setWindowWidth(1440);
    expect(panel()).toBe('720px');
    expect(divider.getAttribute('aria-valuemax')).toBe('720');
  });

  test('dragging the divider left widens the panel', async () => {
    // A window wide enough for 720 beside the left panel and a 360px canvas.
    setWindowWidth(1440);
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
    // A window wide enough for 720 beside the left panel and a 360px canvas.
    setWindowWidth(1440);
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
    // Round the end to the last tab, and back to the first.
    fireEvent.keyDown(screen.getByTestId('panel-tab-attributes'), {
      key: 'ArrowLeft',
    });
    expect(h.store.getState().rightTab).toBe('chat');
    fireEvent.keyDown(screen.getByTestId('panel-tab-chat'), {
      key: 'ArrowRight',
    });
    expect(h.store.getState().rightTab).toBe('attributes');
  });
});

/** The model's `order.ord_dtm` now. */
const ordDtm = (h: Harness) =>
  h.store
    .getState()
    .loaded!.model.entities.find((item) => item.data.id === 'order')!
    .data.attributes.find((item) => item.id === 'ord_dtm')!;

/** The executes of the command log. */
const executes = (h: Harness) =>
  h.controller.commands().filter((entry) => entry.kind === 'execute');

/** `order.ord_dtm`'s logical name (or note, as a text box) in one cell. */
function DtmCell({ kind = 'cell' }: { kind?: 'cell' | 'field' | 'text' }) {
  const model = useApp((state) => state.loaded?.model);
  const attribute = model?.entities
    .find((item) => item.data.id === 'order')
    ?.data.attributes.find((item) => item.id === 'ord_dtm');
  if (attribute === undefined) return null;
  const text = kind === 'text';
  return (
    <EditableCell
      testId="cell"
      errorTestId="cell-error"
      label={text ? '메모' : '논리명'}
      kind={kind}
      value={text ? (attribute.note ?? '') : attribute.name}
      toEdit={(value) =>
        text
          ? attributeFieldCommand('order', attribute, 'note', value)
          : attributeNameCommand('order', attribute, 'logical', value)
      }
    />
  );
}

const cell = () => screen.getByTestId('cell');

/** Opens a closed cell with a click; a field is already an input. */
function openCell(): HTMLInputElement {
  if (cell().tagName === 'BUTTON') fireEvent.click(cell());
  return cell() as HTMLInputElement;
}

/** Types into the open cell and commits it with `how`, letting the edit settle. */
async function commitWith(
  h: Harness,
  text: string,
  how: 'Enter' | 'blur',
): Promise<void> {
  const input = openCell();
  fireEvent.change(input, { target: { value: text } });
  await act(async () => {
    if (how === 'Enter') fireEvent.keyDown(input, { key: 'Enter' });
    else fireEvent.blur(input);
    await Promise.resolve();
  });
  await act(() => h.settle());
}

describe('편집 칸 (F10 결정 9, 분석 5.1)', () => {
  test('AC-08: Enter commits once; the blur after it commits nothing more', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    expect(cell().tagName).toBe('BUTTON');
    expect(cell().textContent).toBe('주문일시');
    const input = openCell();
    expect(input.tagName).toBe('INPUT');
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('주문일시');
    fireEvent.change(input, { target: { value: '주문 일시' } });
    expect(cell().getAttribute('data-editing')).toBe('true');
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.blur(input);
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(ordDtm(h).name).toBe('주문 일시');
    expect(executes(h)).toHaveLength(1);
    expect(executes(h)[0]).toMatchObject({
      origin: 'ui',
      ok: true,
      command: {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { name: '주문 일시' },
      },
    });
    expect(cell().tagName).toBe('BUTTON');
    expect(cell().textContent).toBe('주문 일시');
    expect(cell().hasAttribute('data-editing')).toBe(false);
  });

  test('a blur commits once', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    await commitWith(h, '주문시각', 'blur');
    expect(ordDtm(h).name).toBe('주문시각');
    expect(executes(h)).toHaveLength(1);
  });

  test('a text box: Enter is a new line, Ctrl+Enter commits', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell kind="text" />);
    const box = cell() as HTMLTextAreaElement;
    expect(box.tagName).toBe('TEXTAREA');
    fireEvent.change(box, { target: { value: '첫 줄' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(executes(h)).toHaveLength(0);
    fireEvent.change(box, { target: { value: '첫 줄\n둘째 줄' } });
    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(ordDtm(h).note).toBe('첫 줄\n둘째 줄');
    expect(executes(h)).toHaveLength(1);
    expect(cell().hasAttribute('data-editing')).toBe(false);
  });

  test('the same value gives no command; Enter closes the cell', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    await commitWith(h, '주문일시', 'Enter');
    expect(executes(h)).toHaveLength(0);
    expect(cell().tagName).toBe('BUTTON');
    expect(document.activeElement).toBe(cell());
  });

  test('Escape drops the text and goes back to the model’s value', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    const input = openCell();
    fireEvent.change(input, { target: { value: '버릴 글' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(cell().tagName).toBe('BUTTON');
    expect(cell().textContent).toBe('주문일시');
    expect(document.activeElement).toBe(cell());
    expect(executes(h)).toHaveLength(0);
  });

  test('a blank logical name: the text under the cell, no command, still editing', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    await commitWith(h, '   ', 'Enter');
    expect(screen.getByTestId('cell-error').textContent).toBe(
      '논리명은 비울 수 없습니다',
    );
    expect(executes(h)).toHaveLength(0);
    expect(cell().getAttribute('data-editing')).toBe('true');
    expect((cell() as HTMLInputElement).value).toBe('   ');
    // Typing again takes the text away.
    fireEvent.change(cell(), { target: { value: '주' } });
    expect(screen.queryByTestId('cell-error')).toBeNull();
  });

  test('FR-04: a change of the model meanwhile leaves the text; the commit goes to the model then', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    const input = openCell();
    fireEvent.change(input, { target: { value: '주문 시각' } });
    await act(async () => {
      await h.store.getState().execute({
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { name: '밖에서 바꾼 이름', note: '밖' },
      });
    });
    expect((cell() as HTMLInputElement).value).toBe('주문 시각');
    expect(cell().getAttribute('data-editing')).toBe('true');
    await act(async () => {
      fireEvent.keyDown(cell(), { key: 'Enter' });
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(ordDtm(h)).toMatchObject({ name: '주문 시각', note: '밖' });
  });

  test('a migrated or locked cell is disabled with its title, and opens nothing', async () => {
    const h = await openApp();
    renderWith(
      h,
      <EditableCell
        testId="locked"
        label="논리명"
        value="고객번호"
        disabled
        title="관계에서 이주된 속성이라 여기서 고치지 못합니다"
        toEdit={() => ({})}
      />,
    );
    const locked = screen.getByTestId('locked');
    expect(locked.getAttribute('aria-disabled')).toBe('true');
    expect(locked.getAttribute('title')).toBe(
      '관계에서 이주된 속성이라 여기서 고치지 못합니다',
    );
    fireEvent.click(locked);
    expect(screen.getByTestId('locked').tagName).toBe('BUTTON');
  });

  test('decision 25: no cell opens while the model cannot be edited', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    expect(cell().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(cell());
    expect(cell().tagName).toBe('BUTTON');
    change(() => h.store.setState({ dialog: null }));
    expect(cell().hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('편집 칸과 쓰기 권한 (F10 FR-05, AC-18, W11b, 분석 5.1)', () => {
  test('a request answered denied: the text stays, editing, the permission band; Escape goes back', async () => {
    const h = await openApp(example(), {
      writeAccess: 'prompt',
      writeAnswer: 'denied',
    });
    renderWith(h, <DtmCell />);
    await commitWith(h, '주문 시각', 'Enter');
    expect(h.writeRequests).toEqual(['shop']);
    expect(ordDtm(h).name).toBe('주문일시');
    expect(executes(h)).toHaveLength(0);
    expect(h.store.getState().notices.map((n) => n.kind)).toContain(
      'permission',
    );
    expect((cell() as HTMLInputElement).value).toBe('주문 시각');
    expect(cell().getAttribute('data-editing')).toBe('true');
    fireEvent.keyDown(cell(), { key: 'Escape' });
    expect(cell().tagName).toBe('BUTTON');
    expect(cell().textContent).toBe('주문일시');
  });

  test('a request whose prompt was closed: the text stays; Enter again asks again and commits the same text', async () => {
    const h = await openApp(example(), {
      writeAccess: 'prompt',
      writeAnswer: 'prompt',
    });
    renderWith(h, <DtmCell />);
    await commitWith(h, '주문 시각', 'blur');
    expect(h.writeRequests).toEqual(['shop']);
    expect(ordDtm(h).name).toBe('주문일시');
    expect((cell() as HTMLInputElement).value).toBe('주문 시각');
    expect(cell().getAttribute('data-editing')).toBe('true');
    // Back in the cell that lost its focus: the same text is there to commit.
    h.writeAnswers.set([...h.adapters.keys()][0]!, 'granted');
    fireEvent.focus(cell());
    await act(async () => {
      fireEvent.keyDown(cell(), { key: 'Enter' });
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(h.writeRequests).toEqual(['shop', 'shop']);
    expect(ordDtm(h).name).toBe('주문 시각');
    expect(executes(h)).toHaveLength(1);
    expect(cell().tagName).toBe('BUTTON');
  });

  test('a blur with no user activation: the request throws NotAllowedError, the text stays', async () => {
    const root = fakeHandle('shop');
    const h = setUpController({
      files: {
        askWritePermission: () =>
          Promise.reject(
            new DOMException('User activation is required.', 'NotAllowedError'),
          ),
      },
    });
    openedApps.push(h);
    h.adapters.set(root, createMemoryFileSystem(example()));
    h.writeAccess.set(root, 'prompt');
    await h.openPicked(root);
    renderWith(h, <DtmCell />);
    await commitWith(h, '주문 시각', 'blur');
    expect(ordDtm(h).name).toBe('주문일시');
    expect(h.store.getState().edit.permission).toBe('prompt');
    expect((cell() as HTMLInputElement).value).toBe('주문 시각');
    expect(cell().getAttribute('data-editing')).toBe('true');
    expect(executes(h)).toHaveLength(0);
  });
});

/** The entity `id` of the model now. */
const entityNow = (h: Harness, id: string) =>
  h.store.getState().loaded!.model.entities.find((item) => item.data.id === id)!
    .data;

const attributeNow = (h: Harness, entity: string, id: string) =>
  entityNow(h, entity).attributes.find((item) => item.id === id)!;

/** Opens the cell `testId`, types `text` and presses Enter, letting the edit settle. */
async function enterIn(h: Harness, testId: string, text: string) {
  fireEvent.keyDown(screen.getByTestId(testId), { key: 'Enter' });
  const input = screen.getByTestId(testId) as HTMLInputElement;
  expect(input.tagName).toBe('INPUT');
  fireEvent.change(input, { target: { value: text } });
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Enter' });
    await Promise.resolve();
  });
  await act(() => h.settle());
}

/** Clicks `testId` (a check box or a button) within act, letting the edit settle. */
async function clickIn(h: Harness, testId: string) {
  await act(async () => {
    fireEvent.click(screen.getByTestId(testId));
    await Promise.resolve();
  });
  await act(() => h.settle());
}

describe('속성 표의 칸 (F10 FR-13, AC-08·09·22·23)', () => {
  test('AC-08: the name cell opens with Enter and commits the logical name', async () => {
    const h = await withOrder();
    const cell = screen.getByTestId('attr-row-ord_dtm-name');
    expect(cell.tagName).toBe('BUTTON');
    await enterIn(h, 'attr-row-ord_dtm-name', '주문 일시');
    expect(attributeNow(h, 'order', 'ord_dtm').name).toBe('주문 일시');
    expect(row('ord_dtm').name).toBe('주문 일시');
  });

  test('a blank logical name shows its text under the cell and runs nothing', async () => {
    const h = await withOrder();
    await enterIn(h, 'attr-row-ord_dtm-name', '');
    expect(screen.getByTestId('attr-row-ord_dtm-name-error').textContent).toBe(
      '논리명은 비울 수 없습니다',
    );
    expect(executes(h)).toHaveLength(0);
  });

  test('the physical name cell: blank opens blank under the ID, Enter runs nothing; a name sets physical.name', async () => {
    const h = await withOrder();
    change(() => h.store.getState().setNames('physical'));
    // The names setting itself is a layout command (F10 FR-12).
    expect(executes(h).map((entry) => entry.command)).toMatchObject([
      { type: 'layout.update' },
    ]);
    fireEvent.keyDown(screen.getByTestId('attr-row-total_amt-name'), {
      key: 'Enter',
    });
    const input = screen.getByTestId(
      'attr-row-total_amt-name',
    ) as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('total_amt');
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
      await Promise.resolve();
    });
    expect(executes(h)).toHaveLength(1);
    await enterIn(h, 'attr-row-total_amt-name', 'TOTAL_AMT');
    expect(attributeNow(h, 'order', 'total_amt').physical?.name).toBe(
      'TOTAL_AMT',
    );
  });

  test('the type cell opens with the logical notation and a list of the domain names', async () => {
    const h = await withOrder();
    fireEvent.click(screen.getByTestId('attr-row-ord_no-type'));
    const input = screen.getByTestId(
      'attr-row-ord_no-type',
    ) as HTMLInputElement;
    expect(input.value).toBe('번호');
    const list = document.getElementById(input.getAttribute('list')!);
    expect(list?.tagName).toBe('DATALIST');
    expect(
      [...list!.querySelectorAll('option')].map((option) => option.value),
    ).toEqual([
      '번호',
      '명',
      '코드',
      '금액',
      '수량',
      '일시',
      '일자',
      '고객유형코드',
    ]);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(executes(h)).toHaveLength(0);
  });

  test('the type cell commits a type and a domain; unreadable text shows the example under it', async () => {
    const h = await withOrder();
    await enterIn(h, 'attr-row-ord_dtm-type', 'datetime(6)');
    expect(attributeNow(h, 'order', 'ord_dtm')).toMatchObject({
      type: { base: 'datetime', precision: 6 },
    });
    expect(attributeNow(h, 'order', 'ord_dtm').domain).toBeUndefined();
    await enterIn(h, 'attr-row-ord_dtm-type', '일자');
    expect(attributeNow(h, 'order', 'ord_dtm').domain).toBe('date');
    await enterIn(h, 'attr-row-ord_dtm-type', 'varchar(10)');
    expect(screen.getByTestId('attr-row-ord_dtm-type-error').textContent).toBe(
      '타입을 읽지 못했습니다. 예: string(100), decimal(12,2), 또는 도메인 이름',
    );
    expect(executes(h)).toHaveLength(2);
  });

  test('AC-09: the PK check on a nullable attribute makes it a key part and NOT NULL in one command', async () => {
    const h = await withOrder();
    await clickIn(h, 'attr-row-total_amt-pk');
    expect(executes(h)).toHaveLength(1);
    expect(executes(h)[0]!.command).toMatchObject({ type: 'batch' });
    expect(
      entityNow(h, 'order').keys!.find((key) => key.kind === 'primary')!
        .attributes,
    ).toEqual(['ord_no', 'total_amt']);
    expect(row('total_amt')).toMatchObject({ pk: true, notNull: true });
    // Off again: key.update. Off for the last one of a parent's key: the core refuses, a toast says why.
    await clickIn(h, 'attr-row-total_amt-pk');
    expect(row('total_amt').pk).toBe(false);
    await clickIn(h, 'attr-row-ord_no-pk');
    expect(executes(h).at(-1)).toMatchObject({ ok: false, code: 'validation' });
    expect(h.store.getState().toast?.message).toMatch(/^고치지 못했습니다: /);
    expect(row('ord_no').pk).toBe(true);
  });

  test('the PK check off on the only key part of an entity with no children: key.delete', async () => {
    const h = await openApp(tinyModel('m'));
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'thing' }));
    await clickIn(h, 'attr-row-thing_no-pk');
    expect(executes(h).at(-1)).toMatchObject({
      ok: true,
      command: { type: 'key.delete', entity: 'thing', id: 'pk' },
    });
    expect(row('thing_no').pk).toBe(false);
  });

  test('the NOT NULL check commits at once; Space toggles it as a native check box', async () => {
    const h = await withOrder();
    const box = screen.getByTestId('attr-row-total_amt-notnull');
    expect(box.getAttribute('type')).toBe('checkbox');
    await clickIn(h, 'attr-row-total_amt-notnull');
    expect(attributeNow(h, 'order', 'total_amt').nullable).toBe(false);
    await clickIn(h, 'attr-row-ord_dtm-notnull');
    expect(attributeNow(h, 'order', 'ord_dtm').nullable).toBeUndefined();
  });

  test('AC-23: an identifying relationship’s attribute locks its type, NOT NULL and PK with the title; its name opens (F11)', async () => {
    const h = await withOrder();
    change(() => h.store.getState().select({ entity: 'order_item' }));
    for (const part of ['type', 'notnull', 'pk']) {
      const cell = screen.getByTestId(`attr-row-ord_no-${part}`);
      expect(cell.getAttribute('aria-disabled'), part).toBe('true');
      expect(cell.getAttribute('title'), part).toBe(
        '관계에서 이주된 속성이라 여기서 고치지 못합니다',
      );
    }
    fireEvent.click(screen.getByTestId('attr-row-ord_no-type'));
    expect(screen.getByTestId('attr-row-ord_no-type').tagName).toBe('BUTTON');
    expect(
      screen.getByTestId('attr-row-ord_no-name').hasAttribute('aria-disabled'),
    ).toBe(false);
    change(() => h.store.getState().select({ entity: 'order' }));
    // A non-identifying one's NOT NULL is that relationship's cardinality.
    expect(
      screen
        .getByTestId('attr-row-cust_no-notnull')
        .hasAttribute('aria-disabled'),
    ).toBe(false);
    for (const part of ['name', 'type', 'notnull', 'pk']) {
      expect(
        screen
          .getByTestId(`attr-row-ord_dtm-${part}`)
          .hasAttribute('aria-disabled'),
      ).toBe(false);
    }
  });

  test('the order buttons: up and down move the row; the first up and the last down are off', async () => {
    const h = await withOrder();
    expect(
      screen.getByTestId('attr-row-ord_no-up').getAttribute('aria-disabled'),
    ).toBe('true');
    expect(
      screen
        .getByTestId('attr-row-created_at-down')
        .getAttribute('aria-disabled'),
    ).toBe('true');
    await clickIn(h, 'attr-row-ord_no-down');
    expect(rowIds().slice(0, 2)).toEqual([
      'attr-row-cust_no',
      'attr-row-ord_no',
    ]);
    await clickIn(h, 'attr-row-ord_no-up');
    expect(rowIds().slice(0, 2)).toEqual([
      'attr-row-ord_no',
      'attr-row-cust_no',
    ]);
    await clickIn(h, 'attr-row-ord_no-up');
    expect(executes(h)).toHaveLength(2);
  });

  test('Tab reaches every cell: each is a button or a native input, none out of the tab order', async () => {
    await withOrder();
    for (const part of ['pk', 'name', 'type', 'notnull', 'up', 'down']) {
      const cell = screen.getByTestId(`attr-row-ord_dtm-${part}`);
      expect(['BUTTON', 'INPUT'], part).toContain(cell.tagName);
      expect(cell.getAttribute('tabindex'), part).not.toBe('-1');
    }
  });

  test('clicking a row chooses its attribute', async () => {
    const h = await withOrder();
    fireEvent.click(
      screen
        .getByTestId('attr-row-total_amt')
        .querySelector('.attr-other-name')!,
    );
    expect(h.store.getState().selection).toEqual({
      entity: 'order',
      attribute: 'total_amt',
    });
  });
});

/** Picks `value` in the select `testId` within act, letting the edit settle. */
async function pick(h: Harness, testId: string, value: string) {
  await act(async () => {
    fireEvent.change(screen.getByTestId(testId), { target: { value } });
    await Promise.resolve();
  });
  await act(() => h.settle());
}

/** Types `text` into the field `testId` and leaves it, letting the edit settle. */
async function typeAndLeave(h: Harness, testId: string, text: string) {
  const field = screen.getByTestId(testId);
  fireEvent.change(field, { target: { value: text } });
  await act(async () => {
    fireEvent.blur(field);
    await Promise.resolve();
  });
  await act(() => h.settle());
}

const valueOf = (testId: string) =>
  (screen.getByTestId(testId) as HTMLInputElement | HTMLSelectElement).value;

describe('엔터티 폼 (F10 FR-10·14, AC-10·22)', () => {
  test('AC-10: the definition commits one entity.update; blank unsets it', async () => {
    const h = await withOrder();
    expect(screen.getByTestId('entity-field-definition').tagName).toBe(
      'TEXTAREA',
    );
    await typeAndLeave(h, 'entity-field-definition', '새 정의');
    expect(executes(h).map((entry) => entry.command)).toEqual([
      { type: 'entity.update', id: 'order', set: { definition: '새 정의' } },
    ]);
    expect(entityNow(h, 'order').definition).toBe('새 정의');
    await typeAndLeave(h, 'entity-field-definition', '');
    expect(executes(h).at(-1)!.command).toEqual({
      type: 'entity.update',
      id: 'order',
      unset: ['definition'],
    });
    expect(entityNow(h, 'order').definition).toBeUndefined();
  });

  test('the names: the logical name cannot be blank; the physical name unsets when blank', async () => {
    const h = await withOrder();
    await typeAndLeave(h, 'entity-field-name', ' ');
    expect(screen.getByTestId('entity-field-name-error').textContent).toBe(
      '논리명은 비울 수 없습니다',
    );
    expect(executes(h)).toHaveLength(0);
    fireEvent.keyDown(screen.getByTestId('entity-field-name'), {
      key: 'Escape',
    });
    expect(valueOf('entity-field-name')).toBe('주문');
    await typeAndLeave(h, 'entity-field-name', '주문서');
    await typeAndLeave(h, 'entity-field-physical-name', '');
    expect(entityNow(h, 'order').name).toBe('주문서');
    expect(entityNow(h, 'order').physical?.name).toBeUndefined();
    expect(
      screen.getByTestId('entity-header').querySelector('h2')?.textContent,
    ).toBe('주문서');
  });

  test('AC-10: the scope commits at once; logical is refused by R08: a toast, and the model and the choice stay', async () => {
    const h = await withOrder();
    const before = h.store.getState().loaded!.model;
    await pick(h, 'entity-field-scope', 'logical');
    expect(executes(h)).toHaveLength(1);
    expect(executes(h)[0]).toMatchObject({ ok: false, code: 'validation' });
    expect(h.store.getState().toast?.message).toMatch(/^고치지 못했습니다: /);
    expect(h.store.getState().toast?.message).toContain(
      'scope is wider than its entity',
    );
    expect(h.store.getState().loaded!.model).toBe(before);
    expect(valueOf('entity-field-scope')).toBe('both');
    // A scope the core takes: tag has no attribute or relationship it would narrow.
    change(() => h.store.getState().select({ entity: 'tag' }));
    expect(
      [
        ...(screen.getByTestId('entity-field-scope') as HTMLSelectElement)
          .options,
      ].map((option) => [option.value, option.textContent]),
    ).toEqual([
      ['both', '양쪽'],
      ['logical', '논리 전용'],
      ['physical', '물리 전용'],
    ]);
  });

  test('the schema: a text field without schemas in the manifest, a choice of them and 없음 with', async () => {
    const files = example();
    files['model.yaml'] += lines(
      'schemas:',
      '  - name: shop',
      '  - name: hist',
    );
    const h = await openApp(files);
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().revealEntity('order'));
    const select = screen.getByTestId(
      'entity-field-schema',
    ) as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect([...select.options].map((option) => option.textContent)).toEqual([
      '없음',
      'shop',
      'hist',
    ]);
    await pick(h, 'entity-field-schema', 'hist');
    expect(executes(h).at(-1)!.command).toEqual({
      type: 'entity.update',
      id: 'order',
      set: { physical: { schema: 'hist' } },
    });
    expect(entityNow(h, 'order').physical?.schema).toBe('hist');
    await pick(h, 'entity-field-schema', '');
    expect(entityNow(h, 'order').physical?.schema).toBeUndefined();
  });

  test('FR-10: every area in tree order with a check; only the member areas’ names are links', async () => {
    await withOrder();
    const areas = screen.getByTestId('entity-areas');
    expect(
      [...areas.querySelectorAll('[data-testid^="entity-area-"]')]
        .map((item) => item.getAttribute('data-testid'))
        .filter((id) => !id!.startsWith('entity-area-link-')),
    ).toEqual([
      'entity-area-catalog',
      'entity-area-party',
      'entity-area-sales',
    ]);
    const checked = (id: string) =>
      (screen.getByTestId(`entity-area-${id}`) as HTMLInputElement).checked;
    expect(['catalog', 'party', 'sales'].map(checked)).toEqual([
      false,
      false,
      true,
    ]);
    expect(screen.queryByTestId('entity-area-link-catalog')).toBeNull();
    expect(areas.textContent).toContain('상품');
    expect(screen.getByTestId('entity-area-link-sales').tagName).toBe('BUTTON');
  });

  test('AC-10: checking catalog adds order to it, on the grid of the catalog tab; unchecking sales removes it', async () => {
    const h = await withOrder();
    await clickIn(h, 'entity-area-catalog');
    expect(executes(h).at(-1)!.command).toEqual({
      type: 'subjectArea.addEntities',
      id: 'catalog',
      entities: ['order'],
    });
    const model = h.store.getState().loaded!.model;
    const catalog = model.layouts.find(
      (layout) => layout.data.subjectArea === 'catalog',
    )!.data;
    expect(catalog.nodes ?? {}).not.toHaveProperty('order');
    const view = buildView(model, {
      tab: 'catalog',
      names: 'logical',
      level: 'attribute',
      filter: undefined,
    });
    expect(view.nodes.find((node) => node.id === 'order')?.kind).toBe('entity');
    expect(screen.getByTestId('entity-area-link-catalog')).toBeTruthy();
    await clickIn(h, 'entity-area-sales');
    expect(executes(h).at(-1)!.command).toEqual({
      type: 'subjectArea.removeEntities',
      id: 'sales',
      entities: ['order'],
    });
    expect(screen.queryByTestId('entity-area-link-sales')).toBeNull();
  });

  test('no subject area: no checks, the text 주제영역이 없습니다', async () => {
    const h = await openApp(tinyModel('m'));
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().select({ entity: 'thing' }));
    expect(screen.getByTestId('entity-areas-empty').textContent).toBe(
      '주제영역이 없습니다',
    );
    expect(
      document.querySelector('[data-testid^="entity-area-"][type]'),
    ).toBeNull();
  });

  test('decision 25: the fields are off while the model cannot be edited', async () => {
    const h = await withOrder();
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    for (const id of [
      'entity-field-name',
      'entity-field-scope',
      'entity-field-definition',
      'entity-area-catalog',
    ]) {
      expect(screen.getByTestId(id).getAttribute('aria-disabled'), id).toBe(
        'true',
      );
    }
  });
});

describe('속성 폼 (F10 FR-14, AC-22)', () => {
  const choose = (h: Harness, attribute: string) =>
    change(() => h.store.getState().select({ entity: 'order', attribute }));

  test('no attribute chosen: no form; choosing one shows its fields', async () => {
    const h = await withOrder();
    expect(screen.queryByTestId('attr-form')).toBeNull();
    choose(h, 'ord_dtm');
    const form = screen.getByTestId('attr-form');
    expect(within(form).getByTestId('attr-id').textContent).toBe('ord_dtm');
    expect(
      ['name', 'physical-name', 'scope', 'type', 'definition', 'note'].map(
        (field) => valueOf(`attr-field-${field}`),
      ),
    ).toEqual(['주문일시', 'ORD_DTM', '', '일시', '', '']);
    expect(
      (screen.getByTestId('attr-field-notnull') as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      [
        ...(screen.getByTestId('attr-field-scope') as HTMLSelectElement)
          .options,
      ].map((option) => [option.value, option.textContent]),
    ).toEqual([
      ['', '엔터티를 따름'],
      ['both', '양쪽'],
      ['logical', '논리 전용'],
      ['physical', '물리 전용'],
    ]);
  });

  test('the read-only facts: default, valid values, term, physical type, migrated from', async () => {
    const h = await withOrder();
    const facts = () =>
      Object.fromEntries(
        [...screen.getByTestId('attr-facts').querySelectorAll('dt')].map(
          (dt) => [dt.textContent, dt.nextElementSibling?.textContent],
        ),
      );
    choose(h, 'ord_dtm');
    expect(facts()).toEqual({
      용어: '주문일시 (ord_dtm)',
      '물리 타입': 'datetime',
    });
    choose(h, 'created_at');
    expect(facts()).toMatchObject({ 기본값: 'CURRENT_TIMESTAMP' });
    choose(h, 'cust_no');
    expect(facts()).toMatchObject({
      '물리 타입': 'bigint',
      '이주 출처': 'customer_places_order: 고객.고객번호',
    });
  });

  test('the attribute’s own valid values are listed', async () => {
    const files = replaceIn(
      example(),
      'entities/customer.yaml',
      '  - id: email\n',
      lines(
        '  - id: email',
        '    validValues:',
        '      - value: a',
        '        meaning: 가',
        '      - value: b',
      ),
    );
    const h = await openApp(files);
    renderWith(h, <RightPanel />);
    change(() =>
      h.store.getState().select({ entity: 'customer', attribute: 'email' }),
    );
    const facts = Object.fromEntries(
      [...screen.getByTestId('attr-facts').querySelectorAll('dt')].map((dt) => [
        dt.textContent,
        dt.nextElementSibling?.textContent,
      ]),
    );
    expect(facts).toMatchObject({ 허용값: 'a 가, b' });
  });

  test('fields commit: scope both is set, following the entity unsets; NOT NULL and the type', async () => {
    const h = await withOrder();
    choose(h, 'total_amt');
    await pick(h, 'attr-field-scope', '');
    expect(attributeNow(h, 'order', 'total_amt').scope).toBeUndefined();
    await pick(h, 'attr-field-scope', 'both');
    expect(executes(h).at(-1)!.command).toEqual({
      type: 'attribute.update',
      entity: 'order',
      id: 'total_amt',
      set: { scope: 'both' },
    });
    await clickIn(h, 'attr-field-notnull');
    expect(attributeNow(h, 'order', 'total_amt').nullable).toBe(false);
    await typeAndLeave(h, 'attr-field-type', 'decimal(18,2)');
    expect(attributeNow(h, 'order', 'total_amt').type).toEqual({
      base: 'decimal',
      precision: 18,
      scale: 2,
    });
    await typeAndLeave(h, 'attr-field-type', 'nope');
    expect(screen.getByTestId('attr-field-type-error').textContent).toBe(
      '타입을 읽지 못했습니다. 예: string(100), decimal(12,2), 또는 도메인 이름',
    );
    await typeAndLeave(h, 'attr-field-note', '메모');
    expect(attributeNow(h, 'order', 'total_amt').note).toBe('메모');
  });

  test('a migrated attribute’s scope and type are read only; its names, NOT NULL (non-identifying), definition and note are not (F11)', async () => {
    const h = await withOrder();
    choose(h, 'cust_no');
    for (const field of ['scope', 'type']) {
      expect(
        screen.getByTestId(`attr-field-${field}`).getAttribute('aria-disabled'),
        field,
      ).toBe('true');
    }
    for (const field of [
      'name',
      'physical-name',
      'notnull',
      'definition',
      'note',
    ]) {
      expect(
        screen.getByTestId(`attr-field-${field}`).hasAttribute('aria-disabled'),
        field,
      ).toBe(false);
    }
    await typeAndLeave(h, 'attr-field-definition', '주문한 고객');
    expect(attributeNow(h, 'order', 'cust_no').definition).toBe('주문한 고객');
  });
});

describe('속성 더하기·지우기·순서 (F10 FR-15, AC-01·09)', () => {
  const addInput = () => screen.getByTestId('attr-add') as HTMLInputElement;

  /** Types `text` into the "속성 추가" row and presses Enter (or leaves it). */
  async function addWith(
    h: Harness,
    text: string,
    how: 'Enter' | 'blur' = 'Enter',
  ) {
    fireEvent.change(addInput(), { target: { value: text } });
    await act(async () => {
      if (how === 'Enter') fireEvent.keyDown(addInput(), { key: 'Enter' });
      else fireEvent.blur(addInput());
      await Promise.resolve();
    });
    await act(() => h.settle());
  }

  /** Presses `key` on `target` within act, letting the edit settle. */
  async function press(
    h: Harness,
    target: HTMLElement,
    key: string,
    init: { altKey?: boolean } = {},
  ) {
    await act(async () => {
      fireEvent.keyDown(target, { key, ...init });
      await Promise.resolve();
    });
    await act(() => h.settle());
  }

  test('the add row is an input in the table’s tfoot; the body keeps the seven rows', async () => {
    await withOrder();
    const input = addInput();
    expect(input.tagName).toBe('INPUT');
    expect(input.closest('tfoot')).not.toBeNull();
    expect(input.getAttribute('aria-label')).toBe('속성 추가');
    expect(rowIds()).toHaveLength(7);
  });

  test('단계 5 리뷰 1회차: the add row’s + is a Feather plus beside the input (hidden), not a character of its placeholder', async () => {
    await withOrder();
    const input = addInput() as HTMLInputElement;
    expect(input.placeholder).toBe('속성 추가');
    const icon = input.parentElement!.querySelector('svg.icon');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.getAttribute('width')).toBe('16');
    expect(icon?.querySelectorAll('line')).toHaveLength(2);
  });

  test('blank text (spaces only too) does nothing on Enter or on leaving', async () => {
    const h = await withOrder();
    await addWith(h, '');
    await addWith(h, '   ');
    await addWith(h, '   ', 'blur');
    expect(executes(h)).toHaveLength(0);
    expect(screen.queryByTestId('attr-add-error')).toBeNull();
  });

  test('AC-01: three in a row: each Enter adds one at the end, empties the input and keeps the focus', async () => {
    const h = await withOrder();
    addInput().focus();
    for (const name of ['배송 메모', '포장 여부', '선물 메시지']) {
      await addWith(h, name);
      expect(addInput().value).toBe('');
      expect(document.activeElement).toBe(addInput());
    }
    expect(executes(h).map((entry) => entry.command)).toEqual([
      { type: 'attribute.create', entity: 'order', name: '배송 메모' },
      { type: 'attribute.create', entity: 'order', name: '포장 여부' },
      { type: 'attribute.create', entity: 'order', name: '선물 메시지' },
    ]);
    expect(
      entityNow(h, 'order')
        .attributes.slice(-3)
        .map((each) => each.name),
    ).toEqual(['배송 메모', '포장 여부', '선물 메시지']);
    expect(rowIds()).toHaveLength(10);
  });

  test('leaving the add row with text adds it; the physical view sets the physical name too', async () => {
    const h = await withOrder();
    await addWith(h, '배송 메모', 'blur');
    expect(entityNow(h, 'order').attributes.at(-1)!.name).toBe('배송 메모');
    change(() => h.store.getState().setNames('physical'));
    await addWith(h, 'SHIP_MEMO');
    expect(entityNow(h, 'order').attributes.at(-1)).toMatchObject({
      name: 'SHIP_MEMO',
      physical: { name: 'SHIP_MEMO' },
    });
  });

  test('a refusal of the core: the text stays with the core’s message under it, gone at the next input', async () => {
    const h = await withOrder();
    // The core takes nearly any name, so the edit session's answer stands in for a refusal.
    const message = 'The command would break the model: entities/order.yaml: …';
    const sent: unknown[] = [];
    change(() =>
      h.store.setState({
        execute: (command: unknown) => {
          sent.push(command);
          return Promise.resolve({ ok: false, code: 'validation', message });
        },
      }),
    );
    await addWith(h, '배송 메모');
    expect(sent).toEqual([
      { type: 'attribute.create', entity: 'order', name: '배송 메모' },
    ]);
    expect(addInput().value).toBe('배송 메모');
    expect(screen.getByTestId('attr-add-error').textContent).toBe(message);
    fireEvent.change(addInput(), { target: { value: '배송 메모2' } });
    expect(screen.queryByTestId('attr-add-error')).toBeNull();
  });

  test('a refused write permission is the band’s: the text stays, no text under it', async () => {
    const h = await withOrder();
    change(() =>
      h.store.setState({
        execute: () =>
          Promise.resolve({
            ok: false,
            code: 'not-writable',
            message: 'no permission to write the folder',
          }),
      }),
    );
    await addWith(h, '배송 메모');
    expect(addInput().value).toBe('배송 메모');
    expect(screen.queryByTestId('attr-add-error')).toBeNull();
  });

  test('the attribute form’s 지우기 deletes the attribute without asking', async () => {
    const h = await withOrder();
    change(() =>
      h.store.getState().select({ entity: 'order', attribute: 'total_amt' }),
    );
    await clickIn(h, 'attr-delete');
    expect(executes(h).map((entry) => entry.command)).toEqual([
      { type: 'attribute.delete', entity: 'order', id: 'total_amt' },
    ]);
    expect(rowIds()).not.toContain('attr-row-total_amt');
    expect(screen.queryByTestId('attr-form')).toBeNull();
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
  });

  test('R04: deleting a migrated attribute is refused: the toast, and the row stays', async () => {
    const h = await withOrder();
    change(() =>
      h.store.getState().select({ entity: 'order', attribute: 'cust_no' }),
    );
    await clickIn(h, 'attr-delete');
    expect(executes(h).at(-1)).toMatchObject({ ok: false });
    expect(h.store.getState().toast?.message).toMatch(/^고치지 못했습니다: /);
    expect(rowIds()).toContain('attr-row-cust_no');
  });

  test('Delete on a focused row deletes its attribute; the focus goes to the next row', async () => {
    const h = await withOrder();
    const at = rowIds().indexOf('attr-row-total_amt');
    const next = rowIds()[at + 1]!;
    const tr = screen.getByTestId('attr-row-total_amt');
    expect(tr.getAttribute('tabindex')).toBe('0');
    tr.focus();
    await press(h, tr, 'Delete');
    expect(executes(h).map((entry) => entry.command)).toEqual([
      { type: 'attribute.delete', entity: 'order', id: 'total_amt' },
    ]);
    expect(document.activeElement).toBe(screen.getByTestId(next));
  });

  test('Delete within an open cell is the text’s; on a check box or a button of the row it deletes nothing', async () => {
    const h = await withOrder();
    fireEvent.click(screen.getByTestId('attr-row-ord_dtm-name'));
    await press(h, screen.getByTestId('attr-row-ord_dtm-name'), 'Delete');
    await press(h, screen.getByTestId('attr-row-ord_dtm-notnull'), 'Delete');
    await press(h, screen.getByTestId('attr-row-ord_dtm-up'), 'Delete');
    await press(h, addInput(), 'Delete');
    expect(executes(h)).toHaveLength(0);
    expect(rowIds()).toContain('attr-row-ord_dtm');
  });

  test('Alt+↑·Alt+↓ on a focused row move it and keep the focus; the first row does not go up', async () => {
    const h = await withOrder();
    const tr = () => screen.getByTestId('attr-row-ord_no');
    tr().focus();
    await press(h, tr(), 'ArrowDown', { altKey: true });
    expect(rowIds().slice(0, 2)).toEqual([
      'attr-row-cust_no',
      'attr-row-ord_no',
    ]);
    expect(document.activeElement).toBe(tr());
    await press(h, tr(), 'ArrowUp', { altKey: true });
    expect(rowIds()[0]).toBe('attr-row-ord_no');
    await press(h, tr(), 'ArrowUp', { altKey: true });
    // An arrow without Alt moves nothing.
    await press(h, tr(), 'ArrowDown');
    expect(executes(h)).toHaveLength(2);
    expect(document.activeElement).toBe(tr());
  });

  test('decision 25: no add, delete or move while the model cannot be edited', async () => {
    const h = await withOrder();
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    expect(addInput().getAttribute('aria-disabled')).toBe('true');
    await addWith(h, '배송 메모');
    const tr = screen.getByTestId('attr-row-total_amt');
    await press(h, tr, 'Delete');
    await press(h, tr, 'ArrowUp', { altKey: true });
    change(() =>
      h.store.getState().select({ entity: 'order', attribute: 'total_amt' }),
    );
    expect(
      screen.getByTestId('attr-delete').getAttribute('aria-disabled'),
    ).toBe('true');
    await clickIn(h, 'attr-delete');
    expect(executes(h)).toHaveLength(0);
  });
});

describe('새 엔터티 폼 (F10 FR-09, AC-20·22·23)', () => {
  type Fields = { id: string; name: string; physicalName: string };
  /** The real batch in the whole-model tab, the box at the origin. */
  const inAll = ({ id, name, physicalName }: Fields): Command =>
    newEntityCommand({
      id,
      name,
      physicalName,
      tab: ALL_TAB,
      place: { x: 0, y: 0 },
      pinned: new Map(),
    });
  const field = (part: string) =>
    screen.getByTestId(`new-entity-${part}`) as HTMLInputElement;

  async function openForm(make: (fields: Fields) => Command = inAll) {
    const h = await withOrder();
    change(() => h.store.getState().openNewEntity(make));
    return h;
  }

  /** Clicks 만들기 within act, letting the edit settle. */
  async function create(h: Harness) {
    await clickIn(h, 'new-entity-create');
  }

  test('opening it turns the right panel to the attributes tab and keeps the chosen entity', async () => {
    const h = await withOrder();
    change(() => h.store.getState().setRightTab('issues'));
    change(() => h.store.getState().openNewEntity(inAll));
    expect(h.store.getState().rightTab).toBe('attributes');
    expect(screen.getByTestId('new-entity-form')).toBeTruthy();
    expect(screen.queryByTestId('entity-form')).toBeNull();
    expect(h.store.getState().selection).toEqual({ entity: 'order' });
    for (const part of ['name', 'physical', 'id']) {
      expect(field(part).tagName, part).toBe('INPUT');
    }
    expect(field('name').value).toBe('');
  });

  test('decision 7: the blank ID offers the slug of the physical name, else the logical name; a taken one gets _2', async () => {
    await openForm();
    expect(field('id').placeholder).toBe('entity');
    fireEvent.change(field('name'), { target: { value: 'Delivery Note' } });
    expect(field('id').placeholder).toBe('delivery_note');
    fireEvent.change(field('physical'), { target: { value: 'ORDER' } });
    expect(field('id').placeholder).toBe('order_2');
    expect(field('id').value).toBe('');
  });

  test('a blank logical name and a wrong ID show their text and run nothing', async () => {
    const h = await openForm();
    fireEvent.change(field('name'), { target: { value: '   ' } });
    await create(h);
    expect(screen.getByTestId('new-entity-error').textContent).toBe(
      '논리명을 적어 주세요',
    );
    fireEvent.change(field('name'), { target: { value: '배송' } });
    expect(screen.queryByTestId('new-entity-error')).toBeNull();
    fireEvent.change(field('id'), { target: { value: 'Bad ID' } });
    await act(async () => {
      fireEvent.keyDown(field('id'), { key: 'Enter' });
      await Promise.resolve();
    });
    expect(screen.getByTestId('new-entity-error').textContent).toBe(
      'ID는 영문 소문자·숫자·_·-로 63자까지입니다',
    );
    expect(executes(h)).toHaveLength(0);
  });

  test('만들기 hands the form’s command to the edit session; the new entity is chosen and the form closes', async () => {
    const h = await openForm();
    fireEvent.change(field('name'), { target: { value: '배송' } });
    fireEvent.change(field('physical'), { target: { value: 'DELIVERY' } });
    await create(h);
    expect(executes(h).map((entry) => entry.command)).toEqual([
      inAll({ id: 'delivery', name: '배송', physicalName: 'DELIVERY' }),
    ]);
    expect(entityNow(h, 'delivery').physical?.name).toBe('DELIVERY');
    expect(h.store.getState().selection).toEqual({ entity: 'delivery' });
    expect(screen.queryByTestId('new-entity-form')).toBeNull();
    expect(screen.getByTestId('entity-id').textContent).toBe('delivery');
  });

  test('an ID written by the user is the ID; Enter in a field creates', async () => {
    const h = await openForm();
    fireEvent.change(field('name'), { target: { value: '배송' } });
    fireEvent.change(field('id'), { target: { value: 'ship-1' } });
    await act(async () => {
      fireEvent.keyDown(field('name'), { key: 'Enter' });
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(entityNow(h, 'ship-1').name).toBe('배송');
  });

  test('id-taken: the core’s text under the ID; the form and its text stay', async () => {
    const h = await openForm(({ name }) => ({
      type: 'entity.create',
      id: 'order',
      name,
    }));
    fireEvent.change(field('name'), { target: { value: '배송' } });
    await create(h);
    expect(executes(h).at(-1)).toMatchObject({ ok: false, code: 'id-taken' });
    const error = screen.getByTestId('new-entity-error');
    expect(error.textContent).toContain('order');
    expect(field('id').parentElement!.contains(error)).toBe(true);
    expect(screen.getByTestId('new-entity-form')).toBeTruthy();
    expect(field('name').value).toBe('배송');
  });

  test('취소 and Escape close the form and show the chosen entity again', async () => {
    const h = await openForm();
    fireEvent.change(field('name'), { target: { value: '배송' } });
    fireEvent.click(screen.getByTestId('new-entity-cancel'));
    expect(h.store.getState().newEntity).toBeNull();
    expect(screen.getByTestId('entity-id').textContent).toBe('order');
    change(() => h.store.getState().openNewEntity(inAll));
    expect(field('name').value).toBe('');
    fireEvent.keyDown(field('physical'), { key: 'Escape' });
    expect(screen.queryByTestId('new-entity-form')).toBeNull();
    // Nothing chosen: the empty text again.
    change(() => h.store.getState().select(null));
    change(() => h.store.getState().openNewEntity(inAll));
    fireEvent.click(screen.getByTestId('new-entity-cancel'));
    expect(screen.getByTestId('entity-empty')).toBeTruthy();
    expect(executes(h)).toHaveLength(0);
  });

  test('choosing an entity while the form is open drops it and shows that entity', async () => {
    const h = await openForm();
    fireEvent.change(field('name'), { target: { value: '배송' } });
    change(() => h.store.getState().revealEntity('customer'));
    expect(screen.queryByTestId('new-entity-form')).toBeNull();
    expect(screen.getByTestId('entity-id').textContent).toBe('customer');
    change(() => h.store.getState().openNewEntity(inAll));
    change(() => h.store.getState().select({ entity: 'order' }));
    expect(h.store.getState().newEntity).toBeNull();
  });

  test('decision 25: the fields and 만들기 are off while the model cannot be edited', async () => {
    const h = await openForm();
    fireEvent.change(field('name'), { target: { value: '배송' } });
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    for (const part of ['name', 'physical', 'id', 'create']) {
      expect(
        screen.getByTestId(`new-entity-${part}`).getAttribute('aria-disabled'),
        part,
      ).toBe('true');
    }
    await create(h);
    expect(executes(h)).toHaveLength(0);
    expect(field('name').value).toBe('배송');
  });
});

describe('지우기 대화상자 (F10 FR-10·16, AC-11·22, 부록 E.3)', () => {
  const dialog = () => screen.getByTestId('dialog-delete');
  const texts = () =>
    [...dialog().querySelectorAll('p')].map((line) => line.textContent);
  const buttons = () =>
    [...dialog().querySelectorAll('button')].map((button) => [
      button.getAttribute('data-testid'),
      button.textContent,
    ]);
  const openDialog = () => fireEvent.click(screen.getByTestId('entity-delete'));

  test('an area tab’s own entity: take it out of the area or delete it from the model; nothing runs until a choice', async () => {
    const h = await withOrder();
    expect(h.store.getState().activeTab).toBe('sales');
    openDialog();
    expect(dialog().getAttribute('role')).toBe('dialog');
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(
      dialog().getAttribute('aria-labelledby')!,
    );
    expect(title?.textContent).toBe('주문 지우기');
    expect(texts()).toEqual([
      '이 주제영역에서만 빼거나 모델에서 지울 수 있습니다.',
      '모델에서 지우면 관계 4개, 주제영역 1곳의 자리와 자식 엔터티의 이주된 속성도 없어집니다.',
    ]);
    expect(buttons()).toEqual([
      ['dialog-delete-remove-from-area', '이 주제영역에서 빼기'],
      ['dialog-delete-entity', '모델에서 지우기'],
      ['dialog-delete-cancel', '취소'],
    ]);
    expect(executes(h)).toHaveLength(0);
    await clickIn(h, 'dialog-delete-remove-from-area');
    expect(executes(h).map((entry) => entry.command)).toEqual([
      { type: 'subjectArea.removeEntities', id: 'sales', entities: ['order'] },
    ]);
    expect(entityNow(h, 'order')).toBeTruthy();
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
  });

  test('모델에서 지우기 runs entity.delete; the core takes its relationships too', async () => {
    const h = await withOrder();
    openDialog();
    await clickIn(h, 'dialog-delete-entity');
    expect(executes(h).map((entry) => entry.command)).toEqual([
      { type: 'entity.delete', id: 'order' },
    ]);
    const model = h.store.getState().loaded!.model;
    expect(model.entities.some((item) => item.data.id === 'order')).toBe(false);
    expect(
      model.relationships.filter(
        ({ data }) => data.parent === 'order' || data.child === 'order',
      ),
    ).toEqual([]);
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
  });

  test('an outside box of an area tab: only from the model; the subtype count too', async () => {
    const h = await withOrder();
    change(() => {
      h.store.getState().openTab('catalog');
      h.store.getState().select({ entity: 'order_item' });
    });
    expect(h.store.getState().selection).toEqual({ entity: 'order_item' });
    openDialog();
    expect(texts()[0]).toBe(
      '이 엔터티는 이 주제영역에 없습니다. 모델에서 지울 수만 있습니다.',
    );
    expect(buttons().map(([id]) => id)).toEqual([
      'dialog-delete-entity',
      'dialog-delete-cancel',
    ]);
    fireEvent.click(screen.getByTestId('dialog-delete-cancel'));
    change(() => h.store.getState().revealEntity('customer'));
    openDialog();
    expect(texts()[1]).toBe(
      '모델에서 지우면 관계 2개, 서브타입 1개, 주제영역 2곳의 자리와 자식 엔터티의 이주된 속성도 없어집니다.',
    );
    // With no relationship, no migrated attributes are named.
    fireEvent.click(screen.getByTestId('dialog-delete-cancel'));
    change(() => h.store.getState().revealEntity('personal_customer'));
    openDialog();
    expect(texts()[1]).toBe(
      '모델에서 지우면 주제영역 1곳의 자리도 없어집니다.',
    );
  });

  test('the whole-model tab: 모델에서 지웁니다; no second line when nothing goes with it', async () => {
    const h = await openApp(tinyModel('m'));
    renderWith(h, <RightPanel />);
    change(() => {
      h.store.getState().openTab(ALL_TAB);
      h.store.getState().select({ entity: 'thing' });
    });
    openDialog();
    expect(texts()).toEqual(['모델에서 지웁니다.']);
    expect(buttons().map(([id]) => id)).toEqual([
      'dialog-delete-entity',
      'dialog-delete-cancel',
    ]);
    await clickIn(h, 'dialog-delete-entity');
    expect(h.store.getState().loaded!.model.entities).toEqual([]);
  });

  test('취소 and Escape close it with no command; the focus goes back to 지우기', async () => {
    const h = await withOrder();
    screen.getByTestId('entity-delete').focus();
    openDialog();
    expect(document.activeElement).toBe(
      screen.getByTestId('dialog-delete-cancel'),
    );
    fireEvent.click(screen.getByTestId('dialog-delete-cancel'));
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('entity-delete'));
    openDialog();
    fireEvent.keyDown(screen.getByTestId('dialog-delete-entity'), {
      key: 'Escape',
    });
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('entity-delete'));
    expect(executes(h)).toHaveLength(0);
  });

  test('Tab and Shift+Tab stay within the dialog', async () => {
    await withOrder();
    openDialog();
    const first = screen.getByTestId('dialog-delete-remove-from-area');
    const last = screen.getByTestId('dialog-delete-cancel');
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  test('decision 25: 지우기 is off while the model cannot be edited', async () => {
    const h = await withOrder();
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    expect(
      screen.getByTestId('entity-delete').getAttribute('aria-disabled'),
    ).toBe('true');
    openDialog();
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
  });
});

describe('단계 3 리뷰 1회차 (F10 FR-09·10·13·14·16, 결정 9)', () => {
  test('a kept name draft stays bound to the logical name across a switch to physical', async () => {
    const h = await withOrder();
    const physicalBefore = attributeNow(h, 'order', 'ord_dtm').physical?.name;
    expect(physicalBefore).toBeTruthy();
    // A blank logical name keeps its draft with the text under it.
    await enterIn(h, 'attr-row-ord_dtm-name', '');
    expect(screen.getByTestId('attr-row-ord_dtm-name-error')).toBeTruthy();
    change(() => h.store.getState().setNames('physical'));
    const input = screen.getByTestId(
      'attr-row-ord_dtm-name',
    ) as HTMLInputElement;
    expect(input.getAttribute('aria-label')).toBe('논리명');
    expect(input.value).toBe('');
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
      await Promise.resolve();
    });
    await act(() => h.settle());
    // Not an unset of the physical name: the logical name's blank error again.
    expect(attributeNow(h, 'order', 'ord_dtm').physical?.name).toBe(
      physicalBefore,
    );
    expect(
      executes(h).filter(
        (entry) => (entry.command as Command).type !== 'layout.update',
      ),
    ).toHaveLength(0);
    expect(screen.getByTestId('attr-row-ord_dtm-name-error').textContent).toBe(
      '논리명은 비울 수 없습니다',
    );
    fireEvent.change(input, { target: { value: '주문 시각' } });
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(attributeNow(h, 'order', 'ord_dtm')).toMatchObject({
      name: '주문 시각',
      physical: { name: physicalBefore },
    });
    // Committed, the cell follows the setting: the physical name.
    const closed = screen.getByTestId('attr-row-ord_dtm-name');
    expect(closed.tagName).toBe('BUTTON');
    expect(closed.textContent).toBe(physicalBefore);
  });

  test('a closed cell’s accessible name holds its value; a blank physical name its ID', async () => {
    const h = await withOrder();
    expect(
      screen.getByTestId('attr-row-ord_dtm-name').getAttribute('aria-label'),
    ).toBe('논리명: 주문일시');
    expect(
      screen.getByTestId('attr-row-ord_no-type').getAttribute('aria-label'),
    ).toBe('타입: 번호');
    change(() => h.store.getState().setNames('physical'));
    expect(
      screen.getByTestId('attr-row-total_amt-name').getAttribute('aria-label'),
    ).toBe('물리명: total_amt');
  });

  test('form fields are named by their <label>; an area’s name that is not a link labels its check', async () => {
    await withOrder();
    for (const [id, text] of [
      ['entity-field-name', '논리명'],
      ['entity-field-scope', '범위'],
      ['entity-field-definition', '정의'],
    ] as const) {
      const control = screen.getByTestId(id);
      expect(control.hasAttribute('aria-label'), id).toBe(false);
      expect(screen.getAllByLabelText(text)).toContain(control);
    }
    const check = screen.getByTestId('entity-area-catalog') as HTMLInputElement;
    expect(check.checked).toBe(false);
    const name = [...document.querySelectorAll('label')].find(
      (label) => label.htmlFor === check.id,
    );
    expect(name?.textContent).toBe('상품');
    fireEvent.click(screen.getByTestId('attr-row-ord_dtm'));
    expect(
      screen.getByTestId('attr-field-notnull').hasAttribute('aria-label'),
    ).toBe(false);
    expect(screen.getAllByLabelText('NOT NULL')).toContain(
      screen.getByTestId('attr-field-notnull'),
    );
  });

  test('a schema missing from the manifest is shown as itself, not 없음', async () => {
    const files = example();
    files['model.yaml'] += lines('schemas:', '  - name: shop');
    files['entities/order.yaml'] = files['entities/order.yaml']!.replace(
      /^physical:\n/m,
      'physical:\n  schema: legacy\n',
    );
    const h = await openApp(files);
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().revealEntity('order'));
    expect(entityNow(h, 'order').physical?.schema).toBe('legacy');
    const select = screen.getByTestId(
      'entity-field-schema',
    ) as HTMLSelectElement;
    expect([...select.options].map((option) => option.textContent)).toEqual([
      '없음',
      'shop',
      'legacy',
    ]);
    expect(select.value).toBe('legacy');
  });

  test('Escape cancels the new entity form with the focus on 만들기 or 취소; not while composing', async () => {
    const h = await withOrder();
    change(() =>
      h.store.getState().openNewEntity(() => ({ type: 'batch', commands: [] })),
    );
    const create = screen.getByTestId('new-entity-create');
    create.focus();
    fireEvent.keyDown(create, { key: 'Escape', isComposing: true });
    expect(screen.getByTestId('new-entity-form')).toBeTruthy();
    fireEvent.keyDown(create, { key: 'Escape' });
    expect(screen.queryByTestId('new-entity-form')).toBeNull();
    change(() =>
      h.store.getState().openNewEntity(() => ({ type: 'batch', commands: [] })),
    );
    fireEvent.keyDown(screen.getByTestId('new-entity-cancel'), {
      key: 'Escape',
    });
    expect(h.store.getState().newEntity).toBeNull();
    expect(executes(h)).toHaveLength(0);
  });

  test('FR-16: / and Ctrl+K leave the focus in an open dialog; a press on its backdrop keeps it there', async () => {
    const h = await openApp();
    renderWith(
      h,
      <>
        <TopBar />
        <input data-testid="search-input" />
        <RightPanel />
      </>,
    );
    change(() => h.store.getState().revealEntity('order'));
    // With no dialog, / goes to the search box.
    fireEvent.keyDown(screen.getByTestId('entity-delete'), { key: '/' });
    expect(document.activeElement).toBe(screen.getByTestId('search-input'));
    fireEvent.click(screen.getByTestId('entity-delete'));
    const cancel = screen.getByTestId('dialog-delete-cancel');
    expect(document.activeElement).toBe(cancel);
    for (const init of [{ key: '/' }, { key: 'k', ctrlKey: true }]) {
      const event = createEvent.keyDown(cancel, init);
      fireEvent(cancel, event);
      // Ctrl+K is stopped (not the browser's); `/` is left alone.
      expect(event.defaultPrevented, init.key).toBe(init.key === 'k');
      expect(document.activeElement, init.key).toBe(cancel);
    }
    const backdrop = screen.getByTestId('dialog-delete').parentElement!;
    const press = createEvent.mouseDown(backdrop);
    fireEvent(backdrop, press);
    expect(press.defaultPrevented).toBe(true);
    // A press on a button of the dialog is left alone.
    const inside = createEvent.mouseDown(cancel);
    fireEvent(cancel, inside);
    expect(inside.defaultPrevented).toBe(false);
  });
});

describe('좁은 속성 표 (F10 FR-13, 디자인 리뷰 P0)', () => {
  test('a physical name may break before and after each _; its text is unchanged', async () => {
    const h = await withOrder();
    change(() => h.store.getState().setNames('physical'));
    const name = screen.getByTestId('attr-row-ord_dtm-name');
    expect(name.textContent).toBe('ORD_DTM');
    // <wbr>_<wbr>: the line takes the later break, after the _, when it fits (review 4: not after only).
    expect(name.querySelectorAll('wbr')).toHaveLength(2);
    expect(name.innerHTML).toBe('ORD<wbr>_<wbr>DTM');
    const other = screen
      .getByTestId('attr-row-ord_dtm')
      .querySelector('.attr-other-name')!;
    expect(other.textContent).toBe('주문일시');
  });

  test('the NOT NULL head reads NN but is named NOT NULL', async () => {
    await withOrder();
    const head = [
      ...screen.getByTestId('attr-table').querySelectorAll('thead th'),
    ][3]!;
    expect(head.getAttribute('title')).toBe('NOT NULL');
    expect(head.querySelector('[aria-hidden="true"]')?.textContent).toBe('NN');
    expect(head.querySelector('.visually-hidden')?.textContent).toBe(
      'NOT NULL',
    );
  });
});

describe('단계 3 리뷰 2회차 (F10 FR-09·13·16, 결정 9)', () => {
  /** The row's `.attr-other-name` text. */
  const otherName = (id: string) =>
    screen.getByTestId(`attr-row-${id}`).querySelector('.attr-other-name')
      ?.textContent ?? '';

  test('FR-16: a press on the dialog’s title or text keeps the focus in it; a press on a button is left alone', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().revealEntity('order'));
    fireEvent.click(screen.getByTestId('entity-delete'));
    const dialog = screen.getByTestId('dialog-delete');
    // Focusable itself: a press that lands on it keeps the focus within.
    expect(dialog.getAttribute('tabindex')).toBe('-1');
    for (const target of [
      dialog,
      dialog.querySelector('h2')!,
      dialog.querySelector('p')!,
    ]) {
      const press = createEvent.mouseDown(target);
      fireEvent(target, press);
      expect(press.defaultPrevented, target.tagName).toBe(true);
    }
    const cancel = screen.getByTestId('dialog-delete-cancel');
    const onButton = createEvent.mouseDown(cancel);
    fireEvent(cancel, onButton);
    expect(onButton.defaultPrevented).toBe(false);
  });

  test('Ctrl+K with a dialog open: the browser’s own Ctrl+K is stopped, the focus stays', async () => {
    const h = await openApp();
    renderWith(
      h,
      <>
        <TopBar />
        <input data-testid="search-input" />
        <RightPanel />
      </>,
    );
    change(() => h.store.getState().revealEntity('order'));
    fireEvent.click(screen.getByTestId('entity-delete'));
    const cancel = screen.getByTestId('dialog-delete-cancel');
    for (const init of [
      { key: 'k', ctrlKey: true },
      { key: 'K', metaKey: true },
    ]) {
      const event = createEvent.keyDown(cancel, init);
      fireEvent(cancel, event);
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(cancel);
    }
    // `/` is left to the dialog.
    const slash = createEvent.keyDown(cancel, { key: '/' });
    fireEvent(cancel, slash);
    expect(slash.defaultPrevented).toBe(false);
  });

  test('decision 9: while a name draft is bound to the logical name, the second line shows the physical name', async () => {
    const h = await withOrder();
    const physical = attributeNow(h, 'order', 'ord_dtm').physical!.name!;
    expect(otherName('ord_dtm')).toBe(physical);
    await enterIn(h, 'attr-row-ord_dtm-name', '');
    change(() => h.store.getState().setNames('physical'));
    // The input is the logical name's; the line under it the other one.
    expect(otherName('ord_dtm')).toBe(physical);
    // Other rows follow the setting.
    expect(otherName('total_amt')).toBe(
      attributeNow(h, 'order', 'total_amt').name,
    );
    const input = screen.getByTestId('attr-row-ord_dtm-name');
    fireEvent.keyDown(input, { key: 'Escape' });
    // Dropped, the cell is the physical name's and the line the logical one.
    expect(otherName('ord_dtm')).toBe('주문일시');
  });

  test('FR-09: the new entity form keeps its text and its error across a visit to the 검증 tab', async () => {
    const h = await withOrder();
    change(() =>
      h.store.getState().openNewEntity(() => ({ type: 'batch', commands: [] })),
    );
    const field = (part: string) =>
      screen.getByTestId(`new-entity-${part}`) as HTMLInputElement;
    fireEvent.change(field('physical'), { target: { value: 'DLV_NOTE' } });
    fireEvent.change(field('id'), { target: { value: 'Bad Id' } });
    // The blank logical name: its error under it.
    fireEvent.click(screen.getByTestId('new-entity-create'));
    expect(screen.getByTestId('new-entity-error').textContent).toBe(
      '논리명을 적어 주세요',
    );
    change(() => h.store.getState().setRightTab('issues'));
    // The 검증 tab shows; the form is gone from sight, not from memory.
    const away = screen.queryByTestId('new-entity-form');
    expect(away === null || away.closest('[hidden]') !== null).toBe(true);
    expect(
      screen.queryByTestId('issue-list') ?? screen.queryByTestId('issue-empty'),
    ).toBeTruthy();
    change(() => h.store.getState().setRightTab('attributes'));
    expect(field('physical').value).toBe('DLV_NOTE');
    expect(field('id').value).toBe('Bad Id');
    expect(field('name').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByTestId('new-entity-error').textContent).toBe(
      '논리명을 적어 주세요',
    );
    expect(executes(h)).toHaveLength(0);
  });

  test('P1: a cell’s input error is a full-width row under its row; example tokens do not break', async () => {
    const h = await withOrder();
    await enterIn(h, 'attr-row-ord_no-type', '???');
    const error = screen.getByTestId('attr-row-ord_no-type-error');
    expect(error.getAttribute('role')).toBe('alert');
    const cell = error.closest('td')!;
    expect(cell.getAttribute('colspan')).toBe('5');
    const errorRow = cell.parentElement!;
    expect(errorRow.previousElementSibling).toBe(
      screen.getByTestId('attr-row-ord_no'),
    );
    expect(
      [...error.querySelectorAll('.error-token')].map((s) => s.textContent),
    ).toEqual(['string(100)', 'decimal(12,2)']);
    expect(error.textContent).toBe(
      '타입을 읽지 못했습니다. 예: string(100), decimal(12,2), 또는 도메인 이름',
    );
    // The name cell's error is a row of its own too.
    await enterIn(h, 'attr-row-ord_dtm-name', '');
    const nameError = screen.getByTestId('attr-row-ord_dtm-name-error');
    expect(nameError.getAttribute('role')).toBe('alert');
    expect(nameError.closest('td')!.getAttribute('colspan')).toBe('5');
    expect(screen.getByTestId('attr-row-ord_dtm').contains(nameError)).toBe(
      false,
    );
    // Dropped, the row goes.
    fireEvent.keyDown(screen.getByTestId('attr-row-ord_dtm-name'), {
      key: 'Escape',
    });
    expect(screen.queryByTestId('attr-row-ord_dtm-name-error')).toBeNull();
    expect(
      screen
        .getByTestId('attr-row-ord_dtm')
        .nextElementSibling?.getAttribute('data-testid'),
    ).toBe('attr-row-total_amt');
  });

  test('P1: with an error row above, Delete and Alt+arrow on a row focus the right row', async () => {
    const h = await withOrder();
    await enterIn(h, 'attr-row-ord_no-type', '???');
    expect(screen.getByTestId('attr-row-ord_no-type-error')).toBeTruthy();
    const press = async (target: HTMLElement, init: object) => {
      target.focus();
      await act(async () => {
        fireEvent.keyDown(target, init);
        await Promise.resolve();
      });
      await act(() => h.settle());
    };
    await press(screen.getByTestId('attr-row-ord_dtm'), { key: 'Delete' });
    expect(document.activeElement).toBe(
      screen.getByTestId('attr-row-total_amt'),
    );
    await press(screen.getByTestId('attr-row-total_amt'), {
      key: 'ArrowUp',
      altKey: true,
    });
    expect(
      rowIds()
        .filter((id) => id !== null)
        .indexOf('attr-row-total_amt'),
    ).toBe(3);
    expect(document.activeElement).toBe(
      screen.getByTestId('attr-row-total_amt'),
    );
  });
});

describe('단계 3 리뷰 3회차 (F10 FR-04, 결정 9)', () => {
  /** Changes `order.ord_dtm` from outside the cell, as another edit would. */
  const outside = async (h: Harness, set: Record<string, unknown>) => {
    await act(async () => {
      await h.store.getState().execute({
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set,
      } as Command);
    });
    await act(() => h.settle());
  };

  for (const how of ['Enter', 'blur'] as const) {
    test(`FR-04: an open cell left as it opened follows the model; ${how} then gives no command`, async () => {
      const h = await openApp();
      renderWith(h, <DtmCell />);
      const input = openCell();
      expect(input.value).toBe('주문일시');
      expect(input.hasAttribute('data-editing')).toBe(false);
      await outside(h, { name: '밖에서 바꾼 이름' });
      expect((cell() as HTMLInputElement).value).toBe('밖에서 바꾼 이름');
      expect(cell().hasAttribute('data-editing')).toBe(false);
      await act(async () => {
        if (how === 'Enter') fireEvent.keyDown(cell(), { key: 'Enter' });
        else fireEvent.blur(cell());
        await Promise.resolve();
      });
      await act(() => h.settle());
      expect(executes(h)).toHaveLength(1);
      expect(ordDtm(h).name).toBe('밖에서 바꾼 이름');
      expect(cell().tagName).toBe('BUTTON');
      expect(cell().textContent).toBe('밖에서 바꾼 이름');
    });
  }

  test('FR-04: an undo while an unchanged cell is open shows the undone value; Enter keeps it', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    await commitWith(h, '주문 시각', 'Enter');
    expect(ordDtm(h).name).toBe('주문 시각');
    openCell();
    await act(async () => {
      await h.store.getState().undo();
    });
    await act(() => h.settle());
    expect(ordDtm(h).name).toBe('주문일시');
    expect((cell() as HTMLInputElement).value).toBe('주문일시');
    await act(async () => {
      fireEvent.keyDown(cell(), { key: 'Enter' });
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(executes(h)).toHaveLength(1);
    expect(ordDtm(h).name).toBe('주문일시');
  });

  test('FR-04: typed back to the model’s value, a field is not editing and follows the model', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell kind="field" />);
    const input = cell() as HTMLInputElement;
    fireEvent.change(input, { target: { value: '주문 시' } });
    expect(input.getAttribute('data-editing')).toBe('true');
    fireEvent.change(input, { target: { value: '주문일시' } });
    expect(input.hasAttribute('data-editing')).toBe(false);
    await outside(h, { name: '밖에서 바꾼 이름' });
    expect((cell() as HTMLInputElement).value).toBe('밖에서 바꾼 이름');
    await act(async () => {
      fireEvent.blur(cell());
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(executes(h)).toHaveLength(1);
    expect(ordDtm(h).name).toBe('밖에서 바꾼 이름');
  });

  test('FR-04: a typed text box keeps its text through an outside change and commits to the model then', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell kind="text" />);
    fireEvent.change(cell(), { target: { value: '내 메모' } });
    await outside(h, { name: '밖에서 바꾼 이름' });
    expect((cell() as HTMLTextAreaElement).value).toBe('내 메모');
    expect(cell().getAttribute('data-editing')).toBe('true');
    await act(async () => {
      fireEvent.blur(cell());
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(ordDtm(h)).toMatchObject({
      name: '밖에서 바꾼 이름',
      note: '내 메모',
    });
  });

  test('FR-04: Escape on an unchanged open cell after an outside change shows the model’s value', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    openCell();
    await outside(h, { name: '밖에서 바꾼 이름' });
    fireEvent.keyDown(cell(), { key: 'Escape' });
    expect(cell().tagName).toBe('BUTTON');
    expect(cell().textContent).toBe('밖에서 바꾼 이름');
    expect(executes(h)).toHaveLength(1);
  });

  test('onDraft tells a real draft only: not on opening, true on a change; a cell lets it go when it closes', async () => {
    const h = await openApp();
    const told: boolean[] = [];
    renderWith(
      h,
      <EditableCell
        testId="cell"
        label="논리명"
        value="주문일시"
        toEdit={() => ({})}
        onDraft={(active) => told.push(active)}
      />,
    );
    const input = openCell();
    expect(told).toEqual([]);
    fireEvent.change(input, { target: { value: '주문' } });
    expect(told).toEqual([true]);
    // Typed back, the open cell keeps the draft's binding (round 4) till it closes.
    fireEvent.change(input, { target: { value: '주문일시' } });
    expect(told).toEqual([true]);
    fireEvent.change(input, { target: { value: '주문 일시' } });
    expect(told).toEqual([true]);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(told).toEqual([true, false]);
    // Opened and closed again without typing: nothing.
    openCell();
    fireEvent.keyDown(cell(), { key: 'Escape' });
    expect(told).toEqual([true, false]);
  });

  test('the table’s type cell opened unchanged follows an outside type change; Enter gives no command', async () => {
    const h = await withOrder();
    fireEvent.keyDown(screen.getByTestId('attr-row-ord_dtm-type'), {
      key: 'Enter',
    });
    const before = (
      screen.getByTestId('attr-row-ord_dtm-type') as HTMLInputElement
    ).value;
    await outside(h, { domain: 'code' });
    const input = screen.getByTestId(
      'attr-row-ord_dtm-type',
    ) as HTMLInputElement;
    expect(input.value).not.toBe(before);
    expect(input.value).toBe('코드');
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(
      executes(h).filter(
        (entry) => (entry.command as Command).type !== 'layout.update',
      ),
    ).toHaveLength(1);
    expect(attributeNow(h, 'order', 'ord_dtm').domain).toBe('code');
  });

  test('the table’s name cell opened unchanged is not bound: it follows a switch of the names setting', async () => {
    const h = await withOrder();
    fireEvent.keyDown(screen.getByTestId('attr-row-ord_dtm-name'), {
      key: 'Enter',
    });
    change(() => h.store.getState().setNames('physical'));
    const input = screen.getByTestId(
      'attr-row-ord_dtm-name',
    ) as HTMLInputElement;
    expect(input.getAttribute('aria-label')).toBe('물리명');
    expect(input.value).toBe(
      attributeNow(h, 'order', 'ord_dtm').physical!.name,
    );
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(
      executes(h).filter(
        (e) => (e.command as Command).type !== 'layout.update',
      ),
    ).toHaveLength(0);
  });
});

describe('단계 3 리뷰 4회차 (F10 FR-04, 결정 9)', () => {
  /** Runs `command` as another edit would (outside the cells), and lets it settle. */
  const outside = async (h: Harness, command: Record<string, unknown>) => {
    let ok = false;
    await act(async () => {
      ok = (await h.store.getState().execute(command as unknown as Command)).ok;
    });
    await act(() => h.settle());
    expect(ok, JSON.stringify(command)).toBe(true);
  };
  const rename = (name: string) => ({
    type: 'attribute.update',
    entity: 'order',
    id: 'ord_dtm',
    set: { name },
  });
  const nameCell = () =>
    screen.getByTestId('attr-row-ord_dtm-name') as HTMLInputElement;
  const noLayout = (h: Harness) =>
    executes(h).filter(
      (entry) => (entry.command as Command).type !== 'layout.update',
    );
  const toast = (h: Harness) => h.store.getState().toast?.message ?? null;

  test('FR-04: a draft the model comes to equal is no draft; the next change shows in the input and a blur gives no command', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell />);
    fireEvent.change(openCell(), { target: { value: 'X이름' } });
    expect(cell().getAttribute('data-editing')).toBe('true');
    await outside(h, rename('X이름'));
    expect(cell().hasAttribute('data-editing')).toBe(false);
    await outside(h, rename('Y이름'));
    expect((cell() as HTMLInputElement).value).toBe('Y이름');
    expect(cell().hasAttribute('data-editing')).toBe(false);
    await act(async () => {
      fireEvent.blur(cell());
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(executes(h)).toHaveLength(2);
    expect(ordDtm(h).name).toBe('Y이름');
  });

  test('FR-04: a field’s draft dropped by the model tells onDraft(false); a cell holds its draft’s binding till it closes', async () => {
    const h = await openApp();
    const told: Record<'field' | 'cell', boolean[]> = { field: [], cell: [] };
    function Both() {
      const name = useApp(
        (state) =>
          state
            .loaded!.model.entities.find((item) => item.data.id === 'order')!
            .data.attributes.find((item) => item.id === 'ord_dtm')!.name,
      );
      return (
        <>
          {(['field', 'cell'] as const).map((kind) => (
            <EditableCell
              key={kind}
              testId={kind}
              label="논리명"
              kind={kind}
              value={name}
              toEdit={() => ({})}
              onDraft={(active) => told[kind].push(active)}
            />
          ))}
        </>
      );
    }
    renderWith(h, <Both />);
    fireEvent.change(screen.getByTestId('field'), {
      target: { value: 'X이름' },
    });
    fireEvent.click(screen.getByTestId('cell'));
    fireEvent.change(screen.getByTestId('cell'), {
      target: { value: 'X이름' },
    });
    expect(told).toEqual({ field: [true], cell: [true] });
    await outside(h, rename('X이름'));
    expect(told).toEqual({ field: [true, false], cell: [true] });
    expect(screen.getByTestId('cell').tagName).toBe('INPUT');
    fireEvent.keyDown(screen.getByTestId('cell'), { key: 'Escape' });
    expect(told).toEqual({ field: [true, false], cell: [true, false] });
  });

  test('the table’s name cell: a draft the model comes to equal keeps the name it was bound to while the cell is open', async () => {
    const h = await withOrder();
    fireEvent.keyDown(nameCell(), { key: 'Enter' });
    fireEvent.change(nameCell(), { target: { value: 'X이름' } });
    change(() => h.store.getState().setNames('physical'));
    await outside(h, rename('X이름'));
    expect(nameCell().getAttribute('aria-label')).toBe('논리명');
    expect(nameCell().value).toBe('X이름');
    expect(nameCell().hasAttribute('data-editing')).toBe(false);
    await act(async () => {
      fireEvent.blur(nameCell());
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(noLayout(h)).toHaveLength(1);
    // Closed, the cell follows the names setting again.
    expect(nameCell().tagName).toBe('BUTTON');
    expect(nameCell().textContent).toBe('ORD_DTM');
  });

  test('the table’s name cell: typed back to the bound name’s value after a names switch, the focused input keeps that name', async () => {
    const h = await withOrder();
    fireEvent.keyDown(nameCell(), { key: 'Enter' });
    fireEvent.change(nameCell(), { target: { value: '주문 시' } });
    change(() => h.store.getState().setNames('physical'));
    expect(nameCell().getAttribute('aria-label')).toBe('논리명');
    fireEvent.change(nameCell(), { target: { value: '주문일시' } });
    expect(nameCell().getAttribute('aria-label')).toBe('논리명');
    expect(nameCell().value).toBe('주문일시');
    expect(nameCell().hasAttribute('data-editing')).toBe(false);
    fireEvent.change(nameCell(), { target: { value: '주문일' } });
    expect(nameCell().getAttribute('aria-label')).toBe('논리명');
    fireEvent.change(nameCell(), { target: { value: '주문일시' } });
    await act(async () => {
      fireEvent.keyDown(nameCell(), { key: 'Enter' });
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(noLayout(h)).toHaveLength(0);
    expect(nameCell().tagName).toBe('BUTTON');
    expect(nameCell().textContent).toBe('ORD_DTM');
  });

  test('FR-04: an attribute removed under a draft in its table cell gives the not-found toast with the typed text', async () => {
    const h = await withOrder();
    const total = () => screen.getByTestId('attr-row-total_amt-name');
    fireEvent.keyDown(total(), { key: 'Enter' });
    fireEvent.change(total(), { target: { value: '총액 초안' } });
    await outside(h, {
      type: 'attribute.delete',
      entity: 'order',
      id: 'total_amt',
    });
    expect(screen.queryByTestId('attr-row-total_amt')).toBeNull();
    expect(toast(h)).toBe(
      '고치지 못했습니다: attribute "total_amt" does not exist in entity "order" — 적은 글 "총액 초안"은 저장하지 않았습니다',
    );
    // Nothing was run for it: the toast is the screen's, not a command's.
    expect(executes(h)).toHaveLength(1);
  });

  test('FR-04: an entity removed under a draft in its form gives the entity’s not-found toast', async () => {
    const h = await withOrder();
    fireEvent.change(screen.getByTestId('entity-field-note'), {
      target: { value: '첫 줄\n둘째 줄' },
    });
    await outside(h, { type: 'entity.delete', id: 'order' });
    expect(screen.queryByTestId('entity-form')).toBeNull();
    expect(toast(h)).toBe(
      '고치지 못했습니다: entity "order" does not exist — 적은 글 "첫 줄 둘째 줄"은 저장하지 않았습니다',
    );
  });

  test('FR-04: an undo that removes the attribute under a draft in its form toasts too; a long text is cut', async () => {
    const h = await withOrder();
    await outside(h, {
      type: 'attribute.create',
      entity: 'order',
      id: 'memo_x',
      name: '메모엑스',
    });
    change(() =>
      h.store.getState().select({ entity: 'order', attribute: 'memo_x' }),
    );
    const long = '가'.repeat(50);
    fireEvent.change(screen.getByTestId('attr-field-definition'), {
      target: { value: long },
    });
    await act(async () => {
      await h.store.getState().undo();
    });
    await act(() => h.settle());
    expect(screen.queryByTestId('attr-form')).toBeNull();
    expect(toast(h)).toBe(
      `고치지 못했습니다: attribute "memo_x" does not exist in entity "order" — 적은 글 "${'가'.repeat(30)}…"은 저장하지 않았습니다`,
    );
  });

  test('FR-04: no toast when a draft leaves with its target still there, nor for an open cell without a draft', async () => {
    const h = await withOrder();
    fireEvent.change(screen.getByTestId('entity-field-note'), {
      target: { value: '남긴 글' },
    });
    // Another entity chosen: the form goes, its entity stays.
    change(() => h.store.getState().revealEntity('customer'));
    expect(screen.getByTestId('entity-id').textContent).toBe('customer');
    expect(toast(h)).toBeNull();
    change(() => h.store.getState().revealEntity('order'));
    const total = () => screen.getByTestId('attr-row-total_amt-name');
    fireEvent.keyDown(total(), { key: 'Enter' });
    expect(total().tagName).toBe('INPUT');
    await outside(h, {
      type: 'attribute.delete',
      entity: 'order',
      id: 'total_amt',
    });
    expect(toast(h)).toBeNull();
  });
});

describe('타입 칸의 줄바꿈 (F10 FR-13, 디자인 리뷰 P1)', () => {
  test('a type may break only after its ( : string(200) and its physical type keep their arguments whole', async () => {
    const h = await openApp();
    renderWith(h, <RightPanel />);
    change(() => h.store.getState().revealEntity('address'));
    const type = screen.getByTestId('attr-row-addr-type');
    const logical = type.querySelector('.attr-type-logical')!;
    expect(logical.textContent).toBe('string(200)');
    expect(logical.innerHTML).toBe('string(<wbr>200)');
    const physical = type.querySelector('.attr-type-physical');
    if (physical !== null) {
      expect(physical.innerHTML).toMatch(/^[A-Za-z ]+\(<wbr>[^<]*\)$/);
    }
  });
});

describe('단계 5 디자인 (F10 FR-16·17, AC-21·22)', () => {
  const choose = (h: Harness, attribute: string) =>
    change(() => h.store.getState().select({ entity: 'order', attribute }));

  test('단계 5 리뷰 1회차: the key column’s FK and AK are badges, one each, beside the PK check; no bare mark text', async () => {
    await withOrder();
    const key = (id: string) =>
      screen.getByTestId(`attr-row-${id}`).querySelector('td.attr-key')!;
    const badges = (id: string) =>
      [...key(id).querySelectorAll('.key-badge')].map((badge) => [
        badge.tagName,
        badge.textContent,
      ]);
    expect(badges('cust_no')).toEqual([['SPAN', 'FK']]);
    expect(badges('ord_dtm')).toEqual([]);
    // The check and the badges, nothing else in the cell.
    expect(
      [...key('cust_no').childNodes].every(
        (node) =>
          node instanceof HTMLElement &&
          (node.matches('input.check') || node.matches('.key-marks')),
      ),
    ).toBe(true);
    expect(key('cust_no').querySelector('.attr-marks')).toBeNull();
  });

  test('the order buttons hold Feather arrows (16px, stroke 2, hidden), no arrow characters; their names stay', async () => {
    await withOrder();
    for (const [part, name] of [
      ['up', '위로'],
      ['down', '아래로'],
    ] as const) {
      const button = screen.getByTestId(`attr-row-ord_dtm-${part}`);
      expect(button.getAttribute('aria-label'), part).toBe(name);
      expect(button.textContent, part).toBe('');
      const icon = button.querySelector('svg.icon');
      expect(icon?.getAttribute('width'), part).toBe('16');
      expect(icon?.getAttribute('stroke-width'), part).toBe('2');
      expect(icon?.getAttribute('stroke-linecap'), part).toBe('round');
      expect(icon?.getAttribute('aria-hidden'), part).toBe('true');
    }
  });

  test('a locked check box or choice is aria-disabled only, like the cells and buttons: it stays in the tab order and a press runs nothing', async () => {
    const h = await withOrder();
    change(() => h.store.getState().select({ entity: 'order_item' }));
    // A migrated attribute's PK and NOT NULL (decision 10).
    for (const id of ['attr-row-ord_no-pk', 'attr-row-ord_no-notnull']) {
      const box = screen.getByTestId(id) as HTMLInputElement;
      expect(box.disabled, id).toBe(false);
      expect(box.hasAttribute('disabled'), id).toBe(false);
      expect(box.getAttribute('aria-disabled'), id).toBe('true');
      const before = box.checked;
      await clickIn(h, id);
      expect((screen.getByTestId(id) as HTMLInputElement).checked, id).toBe(
        before,
      );
    }
    change(() =>
      h.store.getState().select({ entity: 'order_item', attribute: 'ord_no' }),
    );
    for (const id of ['attr-field-scope', 'attr-field-notnull']) {
      const control = screen.getByTestId(id) as
        HTMLInputElement | HTMLSelectElement;
      expect(control.disabled, id).toBe(false);
      expect(control.getAttribute('aria-disabled'), id).toBe('true');
    }
    await pick(h, 'attr-field-scope', 'both');
    expect(valueOf('attr-field-scope')).toBe('');
    await clickIn(h, 'attr-field-notnull');
    // The model cannot be edited: the entity's choices and area checks too (decision 25).
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    for (const id of ['entity-field-scope', 'entity-area-catalog']) {
      const control = screen.getByTestId(id) as
        HTMLInputElement | HTMLSelectElement;
      expect(control.disabled, id).toBe(false);
      expect(control.getAttribute('aria-disabled'), id).toBe('true');
    }
    await pick(h, 'entity-field-scope', 'physical');
    expect(valueOf('entity-field-scope')).toBe('both');
    await clickIn(h, 'entity-area-catalog');
    expect(
      (screen.getByTestId('entity-area-catalog') as HTMLInputElement).checked,
    ).toBe(false);
    expect(executes(h)).toEqual([]);
  });

  test('a locked choice does not open or step: a press and the arrow keys are stopped, Tab is not', async () => {
    const h = await withOrder();
    choose(h, 'cust_no');
    const scope = screen.getByTestId('attr-field-scope');
    const press = createEvent.mouseDown(scope);
    fireEvent(scope, press);
    expect(press.defaultPrevented).toBe(true);
    for (const key of ['ArrowDown', 'ArrowUp', ' ', 'Enter', 'Home']) {
      const down = createEvent.keyDown(scope, { key });
      fireEvent(scope, down);
      expect(down.defaultPrevented, key).toBe(true);
    }
    const tab = createEvent.keyDown(scope, { key: 'Tab' });
    fireEvent(scope, tab);
    expect(tab.defaultPrevented).toBe(false);
    // An open one is left alone.
    choose(h, 'ord_dtm');
    const open = screen.getByTestId('attr-field-scope');
    const free = createEvent.mouseDown(open);
    fireEvent(open, free);
    expect(free.defaultPrevented).toBe(false);
  });

  test('aria-describedby: an input with its text under it is described by that text', async () => {
    const h = await openApp();
    renderWith(h, <DtmCell kind="field" />);
    await commitWith(h, '', 'Enter');
    const error = screen.getByTestId('cell-error');
    expect(error.id).not.toBe('');
    expect(cell().getAttribute('aria-describedby')).toBe(error.id);
    fireEvent.keyDown(cell(), { key: 'Escape' });
    expect(cell().hasAttribute('aria-describedby')).toBe(false);
  });

  test('aria-describedby: a table cell is described by its error row, the add row by its error, the new entity fields by theirs', async () => {
    const h = await withOrder();
    await enterIn(h, 'attr-row-ord_dtm-name', '');
    const nameError = screen.getByTestId('attr-row-ord_dtm-name-error');
    expect(nameError.id).not.toBe('');
    expect(
      screen
        .getByTestId('attr-row-ord_dtm-name')
        .getAttribute('aria-describedby'),
    ).toBe(nameError.id);
    await enterIn(h, 'attr-row-ord_no-type', '???');
    const typeError = screen.getByTestId('attr-row-ord_no-type-error');
    expect(
      screen
        .getByTestId('attr-row-ord_no-type')
        .getAttribute('aria-describedby'),
    ).toBe(typeError.id);
    expect(typeError.id).not.toBe(nameError.id);

    // The add row: the core's refusal (the edit session's answer stands in for one).
    const add = screen.getByTestId('attr-add') as HTMLInputElement;
    expect(add.hasAttribute('aria-describedby')).toBe(false);
    const execute = h.store.getState().execute;
    change(() =>
      h.store.setState({
        execute: () =>
          Promise.resolve({ ok: false, code: 'validation', message: 'no' }),
      }),
    );
    fireEvent.change(add, { target: { value: '배송 메모' } });
    await act(async () => {
      fireEvent.keyDown(add, { key: 'Enter' });
      await Promise.resolve();
    });
    await act(() => h.settle());
    const addError = screen.getByTestId('attr-add-error');
    expect(addError.id).not.toBe('');
    expect(
      screen.getByTestId('attr-add').getAttribute('aria-describedby'),
    ).toBe(addError.id);
    change(() => h.store.setState({ execute }));

    change(() =>
      h.store.getState().openNewEntity(({ id, name, physicalName }) =>
        newEntityCommand({
          id,
          name,
          physicalName,
          tab: ALL_TAB,
          place: { x: 0, y: 0 },
          pinned: new Map(),
        }),
      ),
    );
    await clickIn(h, 'new-entity-create');
    const formError = screen.getByTestId('new-entity-error');
    expect(formError.id).not.toBe('');
    expect(
      screen.getByTestId('new-entity-name').getAttribute('aria-describedby'),
    ).toBe(formError.id);
    expect(
      screen.getByTestId('new-entity-id').hasAttribute('aria-describedby'),
    ).toBe(false);
  });

  test('the two 지우기 buttons are secondary buttons in the danger text color; the dialog’s is the filled destructive one', async () => {
    const h = await withOrder();
    choose(h, 'ord_dtm');
    for (const id of ['entity-delete', 'attr-delete']) {
      expect(screen.getByTestId(id).className, id).toBe(
        'button small danger-text',
      );
    }
    fireEvent.click(screen.getByTestId('entity-delete'));
    expect(screen.getByTestId('dialog-delete-entity').className).toBe(
      'button destructive',
    );
  });

  test('the IDs in the form heads are set alike: the monospace secondary .form-id', async () => {
    const h = await withOrder();
    choose(h, 'ord_dtm');
    for (const id of ['entity-id', 'attr-id']) {
      expect(screen.getByTestId(id).className, id).toBe('form-id mono');
    }
    expect(screen.getByTestId('attr-id').closest('h3')?.className).toBe(
      'form-title',
    );
  });
});
