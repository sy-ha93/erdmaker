import {
  createMemoryFileSystem,
  loadModel,
  validateModel,
} from '@erdmaker/core';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  change,
  example,
  openApp,
  openedApps,
  renderWith,
  tearDownApps,
} from '../testing/app';
import { fakeHandle, setUpController } from '../testing/controller';
import { App } from './App';
import { runRelating } from './relate';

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

async function opened(files = example()) {
  const h = await openApp(files);
  renderWith(h, <App store={h.store} />);
  return { h, model: () => h.store.getState().loaded!.model };
}

describe('새 모델 만들기 (U-02)', () => {
  test('a name and a DBMS, into an empty folder with a repository of its own', async () => {
    const h = setUpController();
    openedApps.push(h);
    renderWith(h, <App store={h.store} />);
    click('new-model');
    click('new-model-create');
    expect(by('new-model-problem').textContent).toContain('이름');
    type('new-model-name', '학사 관리');
    click('new-model-dbms-mysql');
    const root = fakeHandle('school');
    const fs = createMemoryFileSystem({
      '.git/HEAD': 'ref: refs/heads/main\n',
    });
    h.adapters.set(root, fs);
    h.picks.push(root);
    click('new-model-create');
    await waitFor(() => expect(h.store.getState().status).toBe('ready'));
    expect(screen.queryByTestId('dialog-new-model')).toBeNull();
    const { model } = await loadModel(fs, '');
    expect(model.manifest!.data).toMatchObject({
      name: '학사 관리',
      targets: [{ dbms: 'mysql' }],
    });
    expect(validateModel(model)).toEqual([]);
  });
});

describe('주제영역 관리 (U-08)', () => {
  test('made, named, moved to a group and deleted; its entities stay', async () => {
    const { h, model } = await opened();
    const area = (id: string) =>
      model().subjectAreas.find(({ data }) => data.id === id)?.data;
    const entities = model().entities.length;
    click('areas-manage');
    type('area-new-name', '배송');
    fireEvent.submit(by('area-add').closest('form')!);
    await waitFor(() => expect(model().subjectAreas).toHaveLength(4));
    const id = model().subjectAreas.find(({ data }) => data.name === '배송')!
      .data.id;
    await waitFor(() => expect(h.store.getState().activeTab).toBe(id));

    commit(`area-name-${id}`, '배송 관리');
    await waitFor(() => expect(area(id)?.name).toBe('배송 관리'));
    fireEvent.change(by(`area-group-${id}`), { target: { value: 'trade' } });
    await waitFor(() => expect(area(id)?.group).toBe('trade'));
    commit(`area-name-${id}`, ' ');
    expect(by(`area-name-${id}-error`)).toBeTruthy();

    click('area-delete-sales');
    await waitFor(() => expect(area('sales')).toBeUndefined());
    expect(model().entities).toHaveLength(entities);
    expect(h.store.getState().tabs).not.toContain('sales');
  });
});

describe('키와 타입 (U-01, U-03)', () => {
  test('an index made, changed to a unique key and deleted', async () => {
    const { h, model } = await opened();
    change(() => h.store.getState().revealEntity('address'));
    const keys = () =>
      model()
        .entities.find(({ data }) => data.id === 'address')!
        .data.keys!.filter(({ kind }) => kind !== 'primary');
    expect(keys()).toEqual([]);
    click('key-add');
    click('key-column-addr');
    type('key-physical-name', 'ix_addr');
    fireEvent.submit(by('key-form'));
    await waitFor(() => expect(keys()).toHaveLength(1));
    expect(keys()[0]).toMatchObject({
      kind: 'inversion',
      attributes: ['addr'],
      physical: { name: 'ix_addr' },
    });
    const { id } = keys()[0]!;
    await act(() => h.settle());
    click(`key-edit-${id}`);
    fireEvent.change(by('key-kind'), { target: { value: 'alternate' } });
    fireEvent.submit(by('key-form'));
    await waitFor(() => expect(keys()[0]!.kind).toBe('alternate'));
    click(`key-delete-${id}`);
    await waitFor(() => expect(keys()).toEqual([]));
  });

  test('a key changed elsewhere while its form is open is not turned back', async () => {
    const { h, model } = await opened();
    change(() => h.store.getState().revealEntity('order'));
    const key = () =>
      model()
        .entities.find(({ data }) => data.id === 'order')!
        .data.keys!.find(({ id }) => id === 'ie_ord_dtm')!;
    const elsewhere = (set: object) =>
      act(async () => {
        await h.store.getState().execute({
          type: 'key.update',
          entity: 'order',
          id: 'ie_ord_dtm',
          set,
        } as never);
      });
    click('key-edit-ie_ord_dtm');
    await elsewhere({ kind: 'alternate' });
    // Only the name typed: the other's kind stays.
    type('key-physical-name', 'ix_new');
    fireEvent.submit(by('key-form'));
    await waitFor(() => expect(key().physical?.name).toBe('ix_new'));
    expect(key().kind).toBe('alternate');

    await act(() => h.settle());
    click('key-edit-ie_ord_dtm');
    await elsewhere({ physical: { name: 'ix_other' } });
    type('key-physical-name', 'ix_mine');
    fireEvent.submit(by('key-form'));
    expect(by('key-clash')).toBeTruthy();
    expect(key().physical?.name).toBe('ix_other');
  });

  test('a new type tells of the DBMS type it dropped', async () => {
    const { h, model } = await opened();
    change(() =>
      h.store.getState().select({ entity: 'product', attribute: 'spec' }),
    );
    const spec = () =>
      model()
        .entities.find(({ data }) => data.id === 'product')!
        .data.attributes.find(({ id }) => id === 'spec')!;
    commit('attr-field-type', 'varchar(100)');
    await waitFor(() => expect(spec().type?.base).toBe('string'));
    expect(spec().physical).toEqual({ name: 'SPEC' });
    await waitFor(() => expect(by('toast').textContent).toContain('뺐습니다'));
    commit('attr-field-type-postgresql', 'varchar(100) COLLATE "C"');
    await waitFor(() =>
      expect(spec().physical?.types).toEqual({
        postgresql: 'varchar(100) COLLATE "C"',
      }),
    );
    await act(() => h.settle());
  });
});

describe('문제를 알리고 그 자리로 간다 (U-09, U-10, U-20)', () => {
  const untyped = () => {
    const files = example();
    files['entities/tag.yaml'] = files['entities/tag.yaml']!.replace(
      / {4}domain: name\n/,
      '',
    );
    return files;
  };

  test('what keeps the DDL from being made is in the issues tab, by logical name', async () => {
    const { h } = await opened(untyped());
    click('issues-button');
    const row = await screen.findByTestId('ddl-error-0');
    expect(row.textContent).toContain('태그.태그명');
    fireEvent.click(row.querySelector('button')!);
    expect(h.store.getState().selection).toEqual({
      entity: 'tag',
      attribute: 'tag_nm',
    });
  });

  test('a problem of the export goes to its attribute and closes the dialog', async () => {
    const { h } = await opened(untyped());
    click('open-ddl');
    fireEvent.click(screen.getAllByTestId('ddl-go')[0]!);
    expect(screen.queryByTestId('dialog-ddl')).toBeNull();
    expect(h.store.getState().selection?.entity).toBe('tag');
  });

  test('a second relationship of the same two tells it shares the foreign key', async () => {
    const { h } = await opened();
    const { relationships } = h.store.getState().loaded!.model;
    const { parent, child } = relationships.find(
      ({ data }) => data.kind !== 'many-to-many' && data.parent !== data.child,
    )!.data;
    await act(() =>
      runRelating(h.store.getState(), {
        parent,
        child,
        kind: 'non-identifying',
      }),
    );
    expect(by('toast').textContent).toContain('외래 키를 함께 씁니다');
  });
});
