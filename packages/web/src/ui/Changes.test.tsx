import type { FileSystemAdapter } from '@erdmaker/core';
import { createMemoryFileSystem } from '@erdmaker/core';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { example, openApp, renderWith, tearDownApps } from '../testing/app';
import { App } from './App';

vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);

const by = (id: string) => screen.getByTestId(id);
const click = (id: string) => fireEvent.click(by(id));

const PATH = '.erdmaker/changesets/c1.json';
const changeset = (commands: unknown[]) =>
  JSON.stringify({
    version: 1,
    model: 'shop',
    title: '쿠폰 추가',
    createdAt: '2026-12-24T00:00:00Z',
    commands,
  });
const COUPON = changeset([
  { type: 'entity.create', id: 'coupon', name: '쿠폰' },
]);

async function opened(text = COUPON) {
  const h = await openApp({ ...example(), [PATH]: text });
  const fs = [...h.adapters.values()].at(-1) as FileSystemAdapter;
  renderWith(h, <App store={h.store} />);
  click('left-tab-changes');
  await waitFor(() => by('changeset-c1'));
  const has = (id: string) =>
    h.store
      .getState()
      .loaded!.model.entities.some(({ data }) => data.id === id);
  return { h, fs, has };
}

describe('변경안 (F14)', () => {
  test('previewed without changing the model, no edit taken meanwhile', async () => {
    const { h, has } = await opened();
    expect(by('changesets-count').textContent).toBe('1');
    expect(by('changeset-c1-summary').textContent).toBe('엔터티 1개 추가');
    click('changeset-c1-preview');
    expect(by('compare-summary').textContent).toBe('엔터티 1개 추가');
    expect(by('change-entity-coupon').textContent).toContain('쿠폰');
    expect(has('coupon')).toBe(false);
    const refused = await h.store
      .getState()
      .execute({ type: 'entity.delete', id: 'tag' });
    expect(refused).toMatchObject({ ok: false, code: 'not-editable' });
    click('compare-end');
    expect(screen.queryByTestId('compare-band')).toBeNull();
  });

  test('the ALTER draft of a preview, and none without a physical change', async () => {
    const { h } = await opened(
      changeset([
        {
          type: 'attribute.update',
          entity: 'customer',
          id: 'email',
          set: { type: { base: 'string', length: 100 } },
        },
        { type: 'entity.delete', id: 'product_tag' },
      ]),
    );
    click('changeset-c1-preview');
    click('compare-alter');
    const text = () => (by('alter-text') as HTMLTextAreaElement).value;
    expect(text()).toContain('TYPE varchar(100)');
    expect(text()).toContain('\n-- DROP TABLE "PRODUCT_TAG";\n');
    expect(by('alter-warnings').textContent).toContain(
      'varchar(320)에서 varchar(100)(으)로 줄어듭니다',
    );
    click('alter-dialect-mysql');
    expect(text()).toContain('MODIFY COLUMN `EMAIL` varchar(100)');
    click('alter-close');
    expect(screen.queryByTestId('dialog-alter')).toBeNull();
    expect(h.store.getState().compare).not.toBeNull();
    click('compare-end');
    expect(screen.queryByTestId('compare-alter')).toBeNull();
  });

  test('accepted: one edit, the model written, the file gone', async () => {
    const { h, fs, has } = await opened();
    click('changeset-c1-preview');
    click('changeset-c1-accept');
    await waitFor(() => by('no-changesets'));
    expect(has('coupon')).toBe(true);
    expect(await fs.readText('entities/coupon.yaml')).toContain('쿠폰');
    await expect(fs.readText(PATH)).rejects.toThrow();
    await h.store.getState().undo();
    expect(has('coupon')).toBe(false);
  });

  test('rejected after asking: only its file goes', async () => {
    const { fs, has } = await opened();
    click('changeset-c1-reject');
    expect(await fs.readText(PATH)).toBe(COUPON);
    click('changeset-c1-reject-yes');
    await waitFor(() => by('no-changesets'));
    await expect(fs.readText(PATH)).rejects.toThrow();
    expect(has('coupon')).toBe(false);
  });

  test('one added to since it was shown is not accepted unseen', async () => {
    const { fs, has } = await opened();
    await fs.writeText(
      PATH,
      changeset([
        { type: 'entity.create', id: 'coupon', name: '쿠폰' },
        { type: 'entity.delete', id: 'tag' },
      ]),
    );
    click('changeset-c1-accept');
    await waitFor(() =>
      expect(by('changeset-c1-summary').textContent).toContain('삭제'),
    );
    expect(by('toast').textContent).toContain('그 사이에 바뀌었습니다');
    expect(has('coupon')).toBe(false);
  });

  test('added to while being accepted: the file stays with what was added', async () => {
    const { h, fs, has } = await opened();
    const more = changeset([
      { type: 'entity.create', id: 'coupon', name: '쿠폰' },
      { type: 'entity.create', id: 'event', name: '행사' },
    ]);
    const write = fs.writeText.bind(fs);
    fs.writeText = async (path, text) => {
      await write(path, text);
      if (path === 'entities/coupon.yaml') await write(PATH, more);
    };
    click('changeset-c1-accept');
    await waitFor(() => by('changeset-c1-stale'));
    await h.store.getState().refreshChangesets();
    expect(has('coupon')).toBe(true);
    expect(has('event')).toBe(false);
    expect(await fs.readText(PATH)).toBe(more);
  });

  test('added to after 거절 was pressed: asked again, not rejected unseen', async () => {
    const { h, fs } = await opened();
    click('changeset-c1-reject');
    by('changeset-c1-reject-yes');
    const more = changeset([
      { type: 'entity.create', id: 'event', name: '행사' },
    ]);
    await fs.writeText(PATH, more);
    await h.store.getState().refreshChangesets();
    await waitFor(() =>
      expect(screen.queryByTestId('changeset-c1-reject-yes')).toBeNull(),
    );
    expect(await fs.readText(PATH)).toBe(more);
  });

  test('its edit written only at the second try: the file goes then', async () => {
    const { fs, has } = await opened();
    const write = fs.writeText.bind(fs);
    fs.writeText = () => Promise.reject(new Error('disk full'));
    click('changeset-c1-accept');
    await waitFor(() => by('notice-save-failed'));
    expect(has('coupon')).toBe(true);
    expect(await fs.readText(PATH)).toBe(COUPON);
    fs.writeText = write;
    click('notice-save-failed-action');
    await waitFor(() => by('no-changesets'));
    await expect(fs.readText(PATH)).rejects.toThrow();
  });

  test('taken back while its write runs, and the write fails: the file stays', async () => {
    const { h, fs, has } = await opened();
    let fail: () => void = () => undefined;
    const write = fs.writeText.bind(fs);
    fs.writeText = () =>
      new Promise((_, reject) => {
        fail = () => reject(new Error('disk full'));
      });
    click('changeset-c1-accept');
    await waitFor(() => expect(has('coupon')).toBe(true));
    await h.store.getState().undo();
    fs.writeText = write;
    fail();
    await h.settle();
    await h.store.getState().refreshChangesets();
    expect(has('coupon')).toBe(false);
    expect(await fs.readText(PATH)).toBe(COUPON);
  });

  test('two accepted while nothing can be written: both files go once it can', async () => {
    const second = '.erdmaker/changesets/c2.json';
    const { fs } = await opened();
    await fs.writeText(
      second,
      changeset([{ type: 'entity.create', id: 'event', name: '행사' }]),
    );
    const write = fs.writeText.bind(fs);
    await waitFor(() => by('changeset-c2'), { timeout: 5000 });
    fs.writeText = () => Promise.reject(new Error('disk full'));
    click('changeset-c1-accept');
    await waitFor(() => by('notice-save-failed'));
    click('changeset-c2-accept');
    await waitFor(() => expect(by('changeset-c2-stale')).toBeTruthy());
    fs.writeText = write;
    click('notice-save-failed-action');
    await waitFor(() => by('no-changesets'));
  });

  test('one that does not fit the model can only be rejected', async () => {
    await opened(changeset([{ type: 'entity.delete', id: 'nope' }]));
    expect(by('changeset-c1-stale').textContent).toContain('받을 수 없습니다');
    expect(screen.queryByTestId('changeset-c1-accept')).toBeNull();
    by('changeset-c1-reject');
  });
});

describe('기준 버전과 비교 (F14)', () => {
  async function withVersion(files: Record<string, string>) {
    const h = await openApp(example(), {
      git: {
        versions: {
          branch: 'work',
          versions: [{ ref: 'refs/heads/main', name: 'main', kind: 'branch' }],
        },
        version: createMemoryFileSystem(files),
      },
    });
    renderWith(h, <App store={h.store} />);
    click('left-tab-changes');
    await waitFor(() => by('compare-start'));
    return h;
  }

  test('main and the folder: the changes, a press goes to one', async () => {
    const old = example();
    old['entities/customer.yaml'] = old['entities/customer.yaml'].replace(
      'length: 320',
      'length: 100',
    );
    const h = await withVersion(old);
    expect(by('branch-name').textContent).toBe('work');
    click('compare-start');
    await waitFor(() => by('compare-band'));
    expect(by('compare-summary').textContent).toBe(
      '엔터티 1개 변경, 속성 1개 변경(타입 1건)',
    );
    expect(by('change-list').textContent).toContain(
      '타입: string(100) → string(320)',
    );
    click('change-entity-customer');
    expect(h.store.getState().selection?.entity).toBe('customer');
  });

  test('one removed since, pressed: the right panel says it is not in the model', async () => {
    const h = await withVersion({
      ...example(),
      'entities/coupon.yaml': 'id: coupon\nname: 쿠폰\nattributes: []\n',
    });
    click('compare-start');
    await waitFor(() => by('compare-band'));
    click('change-entity-coupon');
    expect(h.store.getState().selection?.entity).toBe('coupon');
    expect(by('entity-empty').textContent).toContain('지금 모델에 없는');
    click('compare-end');
    expect(by('entity-empty').textContent).toContain('엔터티를 고르면');
  });

  test('a file the version cannot give stops it, with the reason', async () => {
    await withVersion({ ...example(), 'entities/tag.yaml': 'id: [' });
    click('compare-start');
    await waitFor(() => by('compare-error'));
    expect(by('compare-error').textContent).toContain('entities/tag.yaml');
    expect(screen.queryByTestId('compare-band')).toBeNull();
  });

  test('a folder with no repository says what to open', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    click('left-tab-changes');
    await waitFor(() => by('no-versions'));
    expect(by('no-versions').textContent).toContain('.git');
  });
});
