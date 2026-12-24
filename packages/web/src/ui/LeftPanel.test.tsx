import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import {
  change,
  example,
  openApp,
  renderWith,
  tearDownApps,
} from '../testing/app';
import { lines, tinyModel, withSchema } from '../testing/model-text';
import { LeftPanel } from './LeftPanel';

afterEach(tearDownApps);

/** The example with `order` in `sales_db`, the rest in `main` (two schemas). */
function twoSchemas() {
  const files = example();
  for (const path of Object.keys(files)) {
    if (!path.startsWith('entities/')) continue;
    const schema = path === 'entities/order.yaml' ? 'sales_db' : 'main';
    files[path] = withSchema(files[path], schema);
  }
  files['model.yaml'] += lines(
    'schemas:',
    '  - name: main',
    '  - name: sales_db',
  );
  return files;
}

const rowIds = (testId: string) =>
  [...screen.getByTestId(testId).querySelectorAll('[data-testid]')]
    .map((e) => e.getAttribute('data-testid'))
    .filter(
      (id) => id?.startsWith('entity-row-') || id?.startsWith('search-result-'),
    );

describe('왼쪽 패널', () => {
  test('the tree: 전체, the groups and areas with counts; the open tab is selected', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    expect(screen.getByRole('tree')).toBe(screen.getByTestId('tree'));
    expect(screen.getByTestId('tree-all').textContent).toBe('전체10');
    expect(
      screen.getByTestId('tree-group-master').getAttribute('aria-expanded'),
    ).toBe('true');
    expect(screen.getByTestId('tree-area-catalog-count').textContent).toBe('4');
    expect(
      screen.getByTestId('tree-area-catalog').getAttribute('aria-selected'),
    ).toBe('true');
    expect(
      screen.getByTestId('tree-area-sales').getAttribute('aria-selected'),
    ).toBe('false');
    expect(screen.queryByTestId('tree-group-none')).toBeNull();
  });

  test('clicking an area opens one tab; clicking again adds none; 전체 opens the whole model', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    fireEvent.click(screen.getByTestId('tree-area-sales'));
    fireEvent.click(screen.getByTestId('tree-area-sales'));
    expect(h.store.getState().tabs).toEqual(['catalog', 'sales']);
    expect(
      screen.getByTestId('tree-area-sales').getAttribute('aria-selected'),
    ).toBe('true');
    fireEvent.click(screen.getByTestId('tree-all'));
    expect(h.store.getState().activeTab).toBe('*');
    expect(screen.getByTestId('tree-all').getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  test('a group folds and unfolds; Enter on an area opens it', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    const group = screen.getByTestId('tree-group-trade');
    fireEvent.click(group.querySelector('.tree-group-head')!);
    expect(group.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('tree-area-sales')).toBeNull();
    fireEvent.keyDown(group, { key: 'Enter' });
    expect(group.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(screen.getByTestId('tree-area-party'), { key: 'Enter' });
    expect(h.store.getState().activeTab).toBe('party');
  });

  test('단계 5 리뷰 1회차: a group’s caret is a Feather chevron (16px, stroke 2, hidden), down when open, right when folded; no ▾ ▸ characters', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    const group = screen.getByTestId('tree-group-trade');
    const caret = () => group.querySelector('.tree-caret')!;
    const shape = () => {
      const icon = caret().querySelector('svg.icon');
      return {
        text: caret().textContent,
        hidden: caret().getAttribute('aria-hidden'),
        width: icon?.getAttribute('width'),
        stroke: icon?.getAttribute('stroke-width'),
        points: icon?.querySelector('polyline')?.getAttribute('points'),
      };
    };
    expect(shape()).toEqual({
      text: '',
      hidden: 'true',
      width: '16',
      stroke: '2',
      points: '6 9 12 15 18 9',
    });
    fireEvent.click(group.querySelector('.tree-group-head')!);
    expect(group.getAttribute('aria-expanded')).toBe('false');
    expect(shape()).toMatchObject({ text: '', points: '9 18 15 12 9 6' });
  });

  test('areas with no group sit under "묶음 없음"', async () => {
    const files = tinyModel('m');
    files['subject-areas/s.yaml'] = lines(
      'id: s',
      'name: 에스',
      'entities:',
      '  - thing',
    );
    const h = await openApp(files);
    renderWith(h, <LeftPanel />);
    expect(screen.getByTestId('tree-group-none').textContent).toContain(
      '묶음 없음',
    );
    expect(screen.getByTestId('tree-area-s')).toBeTruthy();
  });

  test('the example has no schema filter; a model of two schemas has one that filters', async () => {
    const plain = await openApp();
    const { unmount } = renderWith(plain, <LeftPanel />);
    expect(screen.queryByTestId('schema-filter')).toBeNull();
    unmount();
    const h = await openApp(twoSchemas());
    renderWith(h, <LeftPanel />);
    const select = screen.getByTestId('schema-filter') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      '전체 스키마',
      'main',
      'sales_db',
    ]);
    fireEvent.change(select, { target: { value: '2' } });
    expect(h.store.getState().schemaFilter).toBe('sales_db');
    expect(rowIds('entity-list')).toEqual(['entity-row-order']);
    expect(screen.getByTestId('tree-area-sales-count').textContent).toBe('1');
    fireEvent.change(select, { target: { value: '0' } });
    expect(h.store.getState().schemaFilter).toBeUndefined();
  });

  test('the entity list: every entity by shown name; one-sided ones marked; clicking reveals', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    expect(rowIds('entity-list')).toHaveLength(10);
    const row = screen.getByTestId('entity-row-product_tag');
    expect(row.tagName).toBe('BUTTON');
    expect(row.textContent).toBe('상품태그PRODUCT_TAG물리');
    fireEvent.click(row);
    const state = h.store.getState();
    expect(state.selection).toEqual({ entity: 'product_tag' });
    expect(state.names).toBe('physical');
    expect(
      screen
        .getByTestId('entity-row-product_tag')
        .getAttribute('data-selected'),
    ).toBe('true');
    expect(
      screen.getByTestId('entity-row-order').getAttribute('data-selected'),
    ).toBe('false');
  });

  test('the fixed-width font follows the physical name, not the place: list rows and search results', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    const fonts = (testId: string) =>
      [...screen.getByTestId(testId).querySelectorAll('span')].map(
        (span) => `${span.textContent}:${span.classList.contains('mono')}`,
      );
    expect(fonts('entity-row-customer')).toEqual([
      '고객:false',
      'CUSTOMER:true',
    ]);
    change(() => h.store.getState().setNames('physical'));
    expect(fonts('entity-row-customer')).toEqual([
      'CUSTOMER:true',
      '고객:false',
    ]);
    fireEvent.change(screen.getByTestId('search-input'), {
      target: { value: '주문일시' },
    });
    expect(fonts('search-result-attribute-order.ord_dtm')).toEqual([
      'ORD_DTM · ORDERS:true',
    ]);
    change(() => h.store.getState().setNames('logical'));
    expect(fonts('search-result-attribute-order.ord_dtm')).toEqual([
      '주문일시 · 주문:false',
    ]);
  });

  test('typing a query shows the results and the clear button in place of the list', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    expect(screen.queryByTestId('search-clear')).toBeNull();
    fireEvent.change(screen.getByTestId('search-input'), {
      target: { value: '주문' },
    });
    expect(screen.queryByTestId('entity-list')).toBeNull();
    expect(rowIds('search-results')).toEqual([
      'search-result-entity-order',
      'search-result-entity-order_item',
      'search-result-attribute-order.ord_no',
      'search-result-attribute-order_item.ord_no',
      'search-result-attribute-order.ord_dtm',
      'search-result-attribute-order.total_amt',
    ]);
    expect(
      screen.getByTestId('search-result-attribute-order.ord_dtm').textContent,
    ).toBe('주문일시 · 주문');
    expect(screen.getByTestId('search-clear')).toBeTruthy();
    expect(h.store.getState().query).toBe('주문');
  });

  test('a query of spaces only is no search: no clear button, the list stays', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    fireEvent.change(screen.getByTestId('search-input'), {
      target: { value: '   ' },
    });
    expect(screen.queryByTestId('search-clear')).toBeNull();
    expect(screen.getByTestId('entity-list')).toBeTruthy();
  });

  test('an attribute result selects its entity and the attribute', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    fireEvent.change(screen.getByTestId('search-input'), {
      target: { value: '주문일시' },
    });
    fireEvent.click(
      screen.getByTestId('search-result-attribute-order.ord_dtm'),
    );
    expect(h.store.getState().selection).toEqual({
      entity: 'order',
      attribute: 'ord_dtm',
    });
    expect(h.store.getState().activeTab).toBe('sales');
  });

  test('Escape and the clear button empty the query; no match says so', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    const input = screen.getByTestId('search-input');
    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.getByTestId('search-empty').textContent).toBe(
      '찾은 것이 없습니다',
    );
    expect(screen.queryByTestId('search-results')).toBeNull();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(h.store.getState().query).toBe('');
    expect(screen.getByTestId('entity-list')).toBeTruthy();
    fireEvent.change(input, { target: { value: 'tag' } });
    fireEvent.click(screen.getByTestId('search-clear'));
    expect(h.store.getState().query).toBe('');
  });

  test('more than 50 results end with "외 n건"', async () => {
    const names = Array.from(
      { length: 60 },
      (_, i) => `e${String(i).padStart(2, '0')}`,
    );
    const h = await openApp(tinyModel('big', { entities: names }));
    renderWith(h, <LeftPanel />);
    fireEvent.change(screen.getByTestId('search-input'), {
      target: { value: 'e' },
    });
    expect(rowIds('search-results')).toHaveLength(50);
    expect(screen.getByTestId('search-more').textContent).toBe('외 70건');
  });

  test('the list follows the names setting of the open tab', async () => {
    const h = await openApp();
    renderWith(h, <LeftPanel />);
    change(() => h.store.getState().setNames('physical'));
    expect(screen.getByTestId('entity-row-order').textContent).toBe(
      'ORDERS주문',
    );
    expect(rowIds('entity-list')[0]).toBe('entity-row-address');
  });
});
