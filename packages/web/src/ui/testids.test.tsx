import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAppStore, type AppStore } from '../state/store';
import { ALL_TAB } from '../state/tabs';
import {
  change,
  example,
  openApp,
  renderWith,
  tearDownApps,
} from '../testing/app';
import { fakeHandle, type Harness } from '../testing/controller';
import { lines, replaceIn, tinyModel, under } from '../testing/model-text';
import { App } from './App';
import { ErrorBoundary } from './screens/ErrorBoundary';

// Component tests do not draw the canvas (plan 2장 5).
vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);

const missing = (ids: string[]) =>
  ids.filter((id) => screen.queryByTestId(id) === null);

const startStore = (): AppStore =>
  createAppStore({
    win: { isSecureContext: true },
    files: {
      isSupported: () => true,
      requestReadAccess: () => Promise.resolve('granted'),
    },
  });

/** The example opened and drawn by `App`. */
async function shownApp(
  files: Record<string, string> = example(),
): Promise<Harness> {
  const h = await openApp(files);
  renderWith(h, <App store={h.store} />);
  return h;
}

/** Areas `a` (two entities of schema `s1`) and `b` (none), with no group; schemas s1, s2. */
function twoSchemas(): Record<string, string> {
  const files = tinyModel('m', {
    entities: ['one', 'two'],
    manifest: lines('schemas:', '  - name: s1', '  - name: s2'),
  });
  for (const id of ['one', 'two']) {
    files[`entities/${id}.yaml`] = files[`entities/${id}.yaml`].replace(
      `name: ${id}\n`,
      lines(`name: ${id}`, 'physical:', '  schema: s1'),
    );
  }
  files['subject-areas/a.yaml'] = lines(
    'id: a',
    'name: A',
    'entities:',
    '  - one',
    '  - two',
  );
  files['subject-areas/b.yaml'] = lines('id: b', 'name: B', 'entities: []');
  return files;
}

/**
 * Appendix D's rows whose check is "구성요소", each in the state its row
 * names (copied from the appendix; the "PW" rows are the canvas's).
 */
describe('AC-25 data-testid', () => {
  test('AC-25 화면: screen-start in start', () => {
    render(<App store={startStore()} />);
    expect(missing(['screen-start'])).toEqual([]);
  });

  test('AC-25 화면: screen-unsupported when the folder API is missing', () => {
    const store = createAppStore({
      win: { isSecureContext: false },
      files: {
        isSupported: () => false,
        requestReadAccess: () => Promise.resolve('granted'),
      },
    });
    render(<App store={store} />);
    expect(missing(['screen-unsupported'])).toEqual([]);
  });

  test('AC-25 화면: screen-loading once a read passes 200 ms; screen-no-model; screen-model-error', async () => {
    const h = await shownApp();
    change(() => h.store.setState({ status: 'loading' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(missing(['screen-loading'])).toEqual([]);
    change(() => h.store.setState({ status: 'no-model' }));
    expect(missing(['screen-no-model'])).toEqual([]);
    change(() => h.store.setState({ status: 'model-error' }));
    expect(missing(['screen-model-error'])).toEqual([]);
  });

  test('AC-25 화면: screen-error when a child throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Thrower = () => {
      throw new Error('boom');
    };
    render(
      <ErrorBoundary onReread={() => undefined}>
        <Thrower />
      </ErrorBoundary>,
    );
    expect(missing(['screen-error'])).toEqual([]);
  });

  test('AC-25 시작: open-folder, open-example; reopen-folder for a picked folder waiting for permission; drop-overlay while dragging', () => {
    const store = startStore();
    render(<App store={store} />);
    expect(missing(['open-folder', 'open-example'])).toEqual([]);
    expect(missing(['reopen-folder'])).toEqual(['reopen-folder']);
    act(() =>
      store.setState({
        remembered: {
          name: 'shop',
          handle: fakeHandle('shop'),
          access: 'prompt',
        },
      }),
    );
    expect(missing(['reopen-folder'])).toEqual([]);
    act(() => store.getState().setDragging(true));
    expect(missing(['drop-overlay'])).toEqual([]);
  });

  test('AC-25 틀: the four regions and the divider', async () => {
    await shownApp();
    expect(
      missing([
        'app-shell',
        'top-bar',
        'left-panel',
        'canvas-region',
        'right-panel',
        'right-panel-resizer',
      ]),
    ).toEqual([]);
  });

  test('AC-25 상단 바: model-name with one model, model-select with two; folder-name, open-other-folder', async () => {
    await shownApp();
    expect(missing(['model-name', 'folder-name', 'open-other-folder'])).toEqual(
      [],
    );
    expect(missing(['model-select'])).toEqual(['model-select']);
    cleanup();
    tearDownApps();
    await shownApp({ ...under('a', example()), ...under('b', example()) });
    expect(missing(['model-select'])).toEqual([]);
    expect(missing(['model-name'])).toEqual(['model-name']);
  });

  test('AC-25 상단 바: the names and level radios; focus-search, fit-view, issues-button, sync-status', async () => {
    await shownApp();
    expect(
      missing([
        'names-logical',
        'names-physical',
        'level-entity',
        'level-key',
        'level-attribute',
        'focus-search',
        'fit-view',
        'issues-button',
        'sync-status',
      ]),
    ).toEqual([]);
  });

  test('AC-25 알림: notice-<kind> and its -close for each kind; -action for dictionary and folder-lost only', async () => {
    const h = await shownApp();
    change(() =>
      h.store.setState({
        notices: [
          { kind: 'dictionary', paths: ['../dictionary'] },
          { kind: 'notation' },
          { kind: 'reload-error', reason: 'x' },
          { kind: 'folder-lost' },
          { kind: 'model-moved', from: 'a', to: 'b' },
          { kind: 'url', target: 'model' },
        ],
      }),
    );
    const kinds = [
      'dictionary',
      'notation',
      'reload-error',
      'folder-lost',
      'model-moved',
      'url',
    ];
    expect(
      missing(
        kinds.flatMap((kind) => [`notice-${kind}`, `notice-${kind}-close`]),
      ),
    ).toEqual([]);
    expect(missing(kinds.map((kind) => `notice-${kind}-action`))).toEqual([
      'notice-notation-action',
      'notice-reload-error-action',
      'notice-model-moved-action',
      'notice-url-action',
    ]);
  });

  test('AC-25 왼쪽: schema-filter with two schemas, none for the example', async () => {
    await shownApp();
    expect(missing(['schema-filter'])).toEqual(['schema-filter']);
    cleanup();
    tearDownApps();
    await shownApp(twoSchemas());
    expect(missing(['schema-filter'])).toEqual([]);
  });

  test('AC-25 왼쪽: the tree with its groups, areas and counts; tree-group-none for an area of no group', async () => {
    await shownApp();
    expect(
      missing([
        'tree',
        'tree-all',
        'tree-group-master',
        'tree-group-trade',
        'tree-area-catalog',
        'tree-area-catalog-count',
        'tree-area-party',
        'tree-area-sales-count',
      ]),
    ).toEqual([]);
    expect(missing(['tree-group-none'])).toEqual(['tree-group-none']);
    cleanup();
    tearDownApps();
    await shownApp(twoSchemas());
    expect(missing(['tree-group-none', 'tree-area-a', 'tree-area-b'])).toEqual(
      [],
    );
  });

  test('AC-25 왼쪽: search-input; with a query search-clear and the results of both kinds; search-empty', async () => {
    const h = await shownApp();
    expect(
      missing(['search-input', 'entity-list', 'entity-row-order']),
    ).toEqual([]);
    expect(missing(['search-clear'])).toEqual(['search-clear']);
    change(() => h.store.getState().setQuery('주문'));
    expect(
      missing([
        'search-clear',
        'search-results',
        'search-result-entity-order',
        'search-result-attribute-order.ord_no',
      ]),
    ).toEqual([]);
    change(() => h.store.getState().setQuery('없는말'));
    expect(missing(['search-empty'])).toEqual([]);
  });

  test('AC-25 왼쪽: search-more in a model of more than 50 hits', async () => {
    const ids = Array.from(
      { length: 60 },
      (_, n) => `e${String(n).padStart(2, '0')}`,
    );
    const h = await shownApp(tinyModel('many', { entities: ids }));
    change(() => h.store.getState().setQuery('e'));
    expect(missing(['search-more'])).toEqual([]);
  });

  test('AC-25 캔버스 위: tab-bar, tab-all and an area tab with their close buttons', async () => {
    const h = await shownApp();
    change(() => h.store.getState().openTab('*'));
    expect(
      missing([
        'tab-bar',
        'tab-all',
        'tab-all-close',
        'tab-area-catalog',
        'tab-area-catalog-close',
      ]),
    ).toEqual([]);
  });

  test('F10 부록 D 탭 줄: add-entity, outside canvas-empty on an empty tab', async () => {
    const h = await shownApp(twoSchemas());
    change(() => h.store.getState().openTab('b'));
    expect(missing(['add-entity', 'canvas-empty'])).toEqual([]);
    expect(
      screen
        .getByTestId('canvas-empty')
        .contains(screen.getByTestId('add-entity')),
    ).toBe(false);
    expect(
      screen.getByTestId('add-entity').getAttribute('aria-disabled'),
    ).toBeNull();
  });

  test('AC-25 캔버스 자리: canvas-empty for a tab with nothing to show; clear-filter when the filter is why', async () => {
    const h = await shownApp(twoSchemas());
    change(() => h.store.getState().openTab('b'));
    expect(missing(['canvas-empty'])).toEqual([]);
    expect(missing(['clear-filter'])).toEqual(['clear-filter']);
    change(() => {
      h.store.getState().openTab('a');
      h.store.getState().setSchemaFilter('s2');
    });
    expect(missing(['canvas-empty', 'clear-filter'])).toEqual([]);
  });

  test('AC-25 오른쪽: the two panel tabs; entity-empty with nothing chosen', async () => {
    await shownApp();
    expect(
      missing(['panel-tab-attributes', 'panel-tab-issues', 'entity-empty']),
    ).toEqual([]);
  });

  test('AC-25 오른쪽: order chosen shows its head, area link, table, rows, keys and relationships', async () => {
    const h = await shownApp();
    change(() => h.store.getState().revealEntity('order'));
    expect(
      missing([
        'entity-header',
        'entity-area-link-sales',
        'attr-table',
        'attr-row-ord_no',
        'attr-row-created_at',
        'key-list',
        'relationship-list',
        'relationship-row-order_ships_to',
      ]),
    ).toEqual([]);
    expect(missing(['entity-empty'])).toEqual(['entity-empty']);
  });

  test('F10 부록 D 오른쪽: order chosen: the entity form, its fields, area checks, member link and entity-delete; the cells and attr-add', async () => {
    const h = await shownApp();
    change(() => h.store.getState().revealEntity('order'));
    const cells = ['pk', 'name', 'type', 'notnull', 'up', 'down'];
    expect(
      missing([
        'entity-form',
        'entity-header',
        ...[
          'name',
          'physical-name',
          'schema',
          'scope',
          'definition',
          'note',
        ].map((field) => `entity-field-${field}`),
        'entity-area-catalog',
        'entity-area-party',
        'entity-area-sales',
        'entity-area-link-sales',
        'entity-delete',
        'attr-row-ord_dtm',
        ...cells.map((cell) => `attr-row-ord_dtm-${cell}`),
        ...cells.map((cell) => `attr-row-cust_no-${cell}`),
        'attr-add',
      ]),
    ).toEqual([]);
    // Only a member area's name is a link (F09's ID kept for it).
    expect(missing(['entity-area-link-catalog'])).toEqual([
      'entity-area-link-catalog',
    ]);
    // The migrated cust_no: its name, type, NOT NULL and PK are off.
    for (const cell of ['pk', 'name', 'type', 'notnull']) {
      expect(
        screen
          .getByTestId(`attr-row-cust_no-${cell}`)
          .getAttribute('aria-disabled'),
        cell,
      ).toBe('true');
    }
  });

  test('F10 부록 D 오른쪽: data-editing on a cell being edited; attr-row-<id>-name-error, attr-row-<id>-type-error and attr-add-error under their inputs', async () => {
    const h = await shownApp();
    change(() => h.store.getState().revealEntity('order'));
    fireEvent.click(screen.getByTestId('attr-row-ord_dtm-type'));
    const input = screen.getByTestId('attr-row-ord_dtm-type');
    expect(input.hasAttribute('data-editing')).toBe(false);
    fireEvent.change(input, { target: { value: 'varchar(10)' } });
    expect(input.getAttribute('data-editing')).toBe('true');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(missing(['attr-row-ord_dtm-type-error'])).toEqual([]);
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('attr-row-ord_dtm-name'));
    const name = screen.getByTestId('attr-row-ord_dtm-name');
    fireEvent.change(name, { target: { value: ' ' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(missing(['attr-row-ord_dtm-name-error'])).toEqual([]);
    expect(screen.queryByTestId('attr-row-ord_dtm-type-error')).toBeNull();
    fireEvent.keyDown(name, { key: 'Escape' });
    change(() =>
      h.store.setState({
        execute: () =>
          Promise.resolve({ ok: false, code: 'validation', message: 'no' }),
      }),
    );
    fireEvent.change(screen.getByTestId('attr-add'), {
      target: { value: '배송 메모' },
    });
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId('attr-add'), { key: 'Enter' });
      await Promise.resolve();
    });
    expect(missing(['attr-add-error'])).toEqual([]);
  });

  test('F10 부록 D 오른쪽: order.ord_dtm chosen: attr-form, its fields and attr-delete', async () => {
    const h = await shownApp();
    change(() =>
      h.store.getState().revealEntity('order', { attribute: 'ord_dtm' }),
    );
    expect(h.store.getState().selection).toEqual({
      entity: 'order',
      attribute: 'ord_dtm',
    });
    expect(
      missing([
        'attr-form',
        ...[
          'name',
          'physical-name',
          'scope',
          'type',
          'notnull',
          'definition',
          'note',
        ].map((field) => `attr-field-${field}`),
        'attr-delete',
      ]),
    ).toEqual([]);
  });

  test('F10 부록 D 오른쪽: the new entity form, its fields and buttons; new-entity-error for a blank name', async () => {
    const h = await shownApp();
    change(() =>
      h.store
        .getState()
        .openNewEntity(({ id, name }) => ({ type: 'entity.create', id, name })),
    );
    expect(
      missing([
        'new-entity-form',
        'new-entity-name',
        'new-entity-physical',
        'new-entity-id',
        'new-entity-create',
        'new-entity-cancel',
      ]),
    ).toEqual([]);
    fireEvent.click(screen.getByTestId('new-entity-create'));
    expect(missing(['new-entity-error'])).toEqual([]);
  });

  test('F10 부록 D 오른쪽: aria-disabled on the cells, fields and buttons while the model cannot be edited', async () => {
    const h = await shownApp();
    change(() => h.store.getState().revealEntity('order'));
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    for (const id of [
      'attr-row-ord_dtm-name',
      'attr-row-ord_dtm-pk',
      'attr-row-ord_dtm-up',
      'attr-add',
      'entity-field-name',
      'entity-area-sales',
      'entity-delete',
    ]) {
      expect(screen.getByTestId(id).getAttribute('aria-disabled'), id).toBe(
        'true',
      );
    }
  });

  test('F10 부록 D 대화상자: dialog-delete and its three buttons from entity-delete of order in the sales tab', async () => {
    const h = await shownApp();
    change(() => h.store.getState().revealEntity('order'));
    expect(missing(['entity-delete'])).toEqual([]);
    fireEvent.click(screen.getByTestId('entity-delete'));
    expect(
      missing([
        'dialog-delete',
        'dialog-delete-remove-from-area',
        'dialog-delete-entity',
        'dialog-delete-cancel',
      ]),
    ).toEqual([]);
    fireEvent.click(screen.getByTestId('dialog-delete-cancel'));
    expect(missing(['dialog-delete'])).toEqual(['dialog-delete']);
  });

  test('F10 부록 D 대화상자: an outside box and the whole-model tab have no dialog-delete-remove-from-area', async () => {
    const h = await shownApp();
    change(() => {
      h.store.getState().openTab('catalog');
      h.store.getState().select({ entity: 'order_item' });
    });
    fireEvent.click(screen.getByTestId('entity-delete'));
    expect(
      missing([
        'dialog-delete',
        'dialog-delete-remove-from-area',
        'dialog-delete-entity',
        'dialog-delete-cancel',
      ]),
    ).toEqual(['dialog-delete-remove-from-area']);
    fireEvent.click(screen.getByTestId('dialog-delete-cancel'));
    change(() => {
      h.store.getState().openTab(ALL_TAB);
      h.store.getState().select({ entity: 'order' });
    });
    fireEvent.click(screen.getByTestId('entity-delete'));
    expect(
      missing(['dialog-delete', 'dialog-delete-remove-from-area']),
    ).toEqual(['dialog-delete-remove-from-area']);
  });

  test('F10 부록 D 대화상자: dialog-conflict and its two choices; dialog-unsaved and its two', async () => {
    const h = await shownApp();
    change(() =>
      h.store.setState({
        dialog: { kind: 'conflict', paths: ['entities/order.yaml'] },
      }),
    );
    expect(
      missing([
        'dialog-conflict',
        'dialog-conflict-take-theirs',
        'dialog-conflict-take-theirs-note',
        'dialog-conflict-keep-mine',
      ]),
    ).toEqual([]);
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    expect(
      missing([
        'dialog-conflict',
        'dialog-unsaved',
        'dialog-unsaved-discard',
        'dialog-unsaved-cancel',
      ]),
    ).toEqual(['dialog-conflict']);
  });

  test('F10 부록 D 알림: the five new bands with their close buttons; -action on permission, drop-readonly and save-failed', async () => {
    const h = await shownApp();
    change(() =>
      h.store.setState({
        notices: [
          { kind: 'permission' },
          { kind: 'drop-readonly' },
          { kind: 'save-failed', reason: 'x' },
          { kind: 'save-partial', reason: 'y' },
          { kind: 'external-change' },
        ],
      }),
    );
    const kinds = [
      'permission',
      'drop-readonly',
      'save-failed',
      'save-partial',
      'external-change',
    ];
    expect(
      missing(
        kinds.flatMap((kind) => [`notice-${kind}`, `notice-${kind}-close`]),
      ),
    ).toEqual([]);
    expect(missing(kinds.map((kind) => `notice-${kind}-action`))).toEqual([
      'notice-save-partial-action',
      'notice-external-change-action',
    ]);
  });

  test('F10 부록 D 토스트: toast and toast-close after one refusal', async () => {
    const h = await shownApp();
    expect(missing(['toast'])).toEqual(['toast']);
    change(() => h.store.getState().refuse('boom'));
    expect(missing(['toast', 'toast-close'])).toEqual([]);
  });

  test('AC-25 오른쪽: issue-empty without issues; issue-list and issue-row-0 with them; issue-more past 200', async () => {
    await shownApp();
    fireEvent.click(screen.getByTestId('panel-tab-issues'));
    expect(missing(['issue-empty'])).toEqual([]);
    cleanup();
    tearDownApps();
    const broken = await shownApp(
      replaceIn(
        example(),
        'entities/tag.yaml',
        'name: 태그\n',
        'name: 태그\nbogus: 1\n',
      ),
    );
    fireEvent.click(screen.getByTestId('panel-tab-issues'));
    expect(missing(['issue-list', 'issue-row-0'])).toEqual([]);
    const issue = broken.store.getState().loaded!.issues[0];
    change(() =>
      broken.store.setState({
        loaded: {
          ...broken.store.getState().loaded!,
          issues: Array.from({ length: 201 }, () => issue),
        },
      }),
    );
    expect(missing(['issue-more', 'issue-row-199'])).toEqual([]);
  });
});
