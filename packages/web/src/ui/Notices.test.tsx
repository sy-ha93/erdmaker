import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { NOTICE_KINDS, type Notice } from '../state/notices';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
import { Notices } from './Notices';
import { Toast } from './Toast';

afterEach(tearDownApps);

const ALL: Notice[] = [
  { kind: 'dictionary', paths: ['../dictionary'] },
  { kind: 'notation' },
  { kind: 'reload-error', reason: 'boom' },
  { kind: 'folder-lost' },
  { kind: 'model-moved', from: 'old', to: '쇼핑몰' },
  { kind: 'url', target: 'area' },
  { kind: 'permission' },
  { kind: 'drop-readonly' },
  { kind: 'save-failed', reason: 'disk full' },
  { kind: 'save-partial', reason: 'cut off' },
  { kind: 'external-change' },
  { kind: 'merge-stopped', what: 'merge' },
];

async function shown(notices: Notice[]) {
  const h = await openApp();
  change(() => h.store.setState({ notices }));
  renderWith(h, <Notices />);
  return h;
}

describe('알림 띠', () => {
  test('every kind has its band and close button, in a role=status', async () => {
    await shown(ALL);
    expect(screen.getByRole('status')).toBeTruthy();
    for (const kind of NOTICE_KINDS) {
      expect(screen.getByTestId(`notice-${kind}`)).toBeTruthy();
      expect(
        screen.getByTestId(`notice-${kind}-close`).getAttribute('aria-label'),
      ).toBe('닫기');
    }
  });

  test('only dictionary, folder-lost, permission, drop-readonly and save-failed have an action', async () => {
    await shown(ALL);
    const actions = NOTICE_KINDS.filter(
      (kind) => screen.queryByTestId(`notice-${kind}-action`) !== null,
    );
    expect(actions).toEqual([
      'dictionary',
      'folder-lost',
      'permission',
      'drop-readonly',
      'save-failed',
      'merge-stopped',
    ]);
  });

  test('the texts follow the spec', async () => {
    await shown(ALL);
    const text = (kind: string) =>
      screen.getByTestId(`notice-${kind}`).querySelector('.notice-text')
        ?.textContent;
    expect(text('dictionary')).toBe(
      '이 모델은 폴더 밖의 사전(../dictionary)을 씁니다. 사전까지 보려면 프로젝트 폴더를 여세요.',
    );
    expect(text('notation')).toBe(
      'IDEF1X 표기는 아직 지원하지 않아 IE로 보입니다',
    );
    expect(text('reload-error')).toBe('폴더를 다시 읽지 못했습니다: boom');
    expect(text('folder-lost')).toBe('폴더에 접근할 수 없습니다');
    expect(text('model-moved')).toBe(
      '모델 폴더 old을 찾지 못해 쇼핑몰를 엽니다',
    );
    expect(text('url')).toBe('주소가 가리키는 주제영역을 찾지 못했습니다');
  });

  test('closing a band removes it from the state', async () => {
    const h = await shown(ALL);
    fireEvent.click(screen.getByTestId('notice-notation-close'));
    expect(h.store.getState().notices.map((n) => n.kind)).not.toContain(
      'notation',
    );
    expect(screen.queryByTestId('notice-notation')).toBeNull();
  });

  test('the dictionary action opens a folder; the folder-lost action asks again', async () => {
    const h = await shown(ALL);
    const openFolder = vi.fn(() => Promise.resolve());
    const reopenLost = vi.fn(() => Promise.resolve());
    change(() => h.store.setState({ openFolder, reopenLost }));
    fireEvent.click(screen.getByTestId('notice-dictionary-action'));
    expect(openFolder).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('notice-folder-lost-action'));
    expect(reopenLost).toHaveBeenCalledTimes(1);
    const lost = screen.getByTestId('notice-folder-lost');
    const other = [...lost.querySelectorAll('button')].find(
      (b) => b.textContent === '폴더 열기',
    );
    fireEvent.click(other!);
    expect(openFolder).toHaveBeenCalledTimes(2);
  });

  test('no band: the status region is there and empty, ready to be read when a band comes', async () => {
    const h = await shown([]);
    const region = screen.getByRole('status');
    expect(region.children).toHaveLength(0);
    change(() => h.store.setState({ notices: [{ kind: 'notation' }] }));
    expect(screen.getByRole('status')).toBe(region);
    expect(region.children).toHaveLength(1);
  });

  test('the url band names a model, a subject area or an entity with the particle of appendix B', async () => {
    const h = await shown([{ kind: 'url', target: 'model' }]);
    const text = () =>
      screen.getByTestId('notice-url').querySelector('.notice-text')
        ?.textContent;
    expect(text()).toBe('주소가 가리키는 모델을 찾지 못했습니다');
    change(() =>
      h.store.setState({ notices: [{ kind: 'url', target: 'area' }] }),
    );
    expect(text()).toBe('주소가 가리키는 주제영역을 찾지 못했습니다');
    change(() =>
      h.store.setState({ notices: [{ kind: 'url', target: 'entity' }] }),
    );
    expect(text()).toBe('주소가 가리키는 엔터티를 찾지 못했습니다');
  });

  test('model-moved names the model opened then, not the one shown now (P-19)', async () => {
    const h = await shown([{ kind: 'model-moved', from: 'b', to: 'a' }]);
    change(() =>
      h.store.setState({
        model: 'c',
        models: [{ dir: 'c', name: '다른 모델' }],
      }),
    );
    expect(
      screen.getByTestId('notice-model-moved').querySelector('.notice-text')
        ?.textContent,
    ).toBe('모델 폴더 b을 찾지 못해 a를 엽니다');
  });
});

describe('F10의 다섯 띠 (부록 E.2)', () => {
  const F10: Notice[] = [
    { kind: 'permission' },
    { kind: 'drop-readonly' },
    { kind: 'save-failed', reason: 'disk full' },
    { kind: 'save-partial', reason: 'cut off' },
    { kind: 'external-change' },
  ];

  test('the texts follow appendix E.2', async () => {
    await shown(F10);
    const text = (kind: string) =>
      screen.getByTestId(`notice-${kind}`).querySelector('.notice-text')
        ?.textContent;
    expect(text('permission')).toBe(
      '이 폴더에 쓸 권한이 없어 편집하지 못했습니다.',
    );
    expect(text('drop-readonly')).toBe(
      "끌어놓은 폴더는 편집할 수 없습니다. '폴더 열기'로 다시 여세요.",
    );
    expect(text('save-failed')).toBe('파일에 쓰지 못했습니다: disk full');
    expect(text('save-partial')).toBe(
      '파일을 쓰다 멈춰 폴더를 다시 읽었습니다. 저장되지 않은 편집이 있을 수 있습니다: cut off',
    );
    expect(text('external-change')).toBe(
      '폴더의 파일이 밖에서 바뀌어 다시 읽었습니다. 실행 취소 기록을 비웠습니다.',
    );
  });

  test('the action labels: 폴더 열기 twice, 다시 시도 once', async () => {
    await shown(F10);
    const label = (kind: string) =>
      screen.getByTestId(`notice-${kind}-action`).textContent;
    expect(label('permission')).toBe('폴더 열기');
    expect(label('drop-readonly')).toBe('폴더 열기');
    expect(label('save-failed')).toBe('다시 시도');
    expect(screen.queryByTestId('notice-save-partial-action')).toBeNull();
    expect(screen.queryByTestId('notice-external-change-action')).toBeNull();
  });

  test('폴더 열기 and 다시 시도 call the store within the click, nothing awaited first', async () => {
    const h = await shown(F10);
    const openFolder = vi.fn(() => Promise.resolve());
    const retrySave = vi.fn();
    change(() => h.store.setState({ openFolder, retrySave }));
    fireEvent.click(screen.getByTestId('notice-permission-action'));
    expect(openFolder).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('notice-drop-readonly-action'));
    expect(openFolder).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId('notice-save-failed-action'));
    expect(retrySave).toHaveBeenCalledTimes(1);
  });

  test('each closes on its own close button', async () => {
    const h = await shown(F10);
    for (const { kind } of F10) {
      fireEvent.click(screen.getByTestId(`notice-${kind}-close`));
      expect(screen.queryByTestId(`notice-${kind}`)).toBeNull();
    }
    expect(h.store.getState().notices).toEqual([]);
  });
});

describe('토스트 (부록 E.4)', () => {
  async function withToast() {
    const h = await openApp();
    renderWith(
      h,
      <>
        <Notices />
        <Toast />
      </>,
    );
    return h;
  }

  test('no toast: nothing drawn, only the bands region is a status', async () => {
    await withToast();
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  test('a toast shows its message in its own status region with a close button', async () => {
    const h = await withToast();
    change(() =>
      h.store.setState({
        toast: { message: '고치지 못했습니다: boom', seq: 1 },
      }),
    );
    const toast = screen.getByTestId('toast');
    expect(toast.getAttribute('role')).toBe('status');
    expect(toast.textContent).toContain('고치지 못했습니다: boom');
    expect(screen.getAllByRole('status')).toHaveLength(2);
    expect(screen.getByTestId('toast-close').getAttribute('aria-label')).toBe(
      '닫기',
    );
  });

  test('단계 5: the close button is the Feather x (16px), not a character; its 44px target is the CSS’s', async () => {
    const h = await withToast();
    change(() =>
      h.store.setState({
        toast: { message: '고치지 못했습니다: boom', seq: 1 },
      }),
    );
    const close = screen.getByTestId('toast-close');
    expect(close.className).toBe('toast-close');
    expect(close.textContent).toBe('');
    expect(close.querySelector('svg.icon')?.getAttribute('width')).toBe('16');
  });

  test('the close button calls the store, and the region goes with the toast', async () => {
    const h = await withToast();
    const closeToast = vi.fn(() => h.store.setState({ toast: null }));
    change(() =>
      h.store.setState({
        closeToast,
        toast: { message: '고치지 못했습니다: boom', seq: 1 },
      }),
    );
    fireEvent.click(screen.getByTestId('toast-close'));
    expect(closeToast).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  test('a new toast with the same message is drawn anew', async () => {
    const h = await withToast();
    change(() =>
      h.store.setState({ toast: { message: '고치지 못했습니다: a', seq: 1 } }),
    );
    const first = screen.getByTestId('toast');
    change(() =>
      h.store.setState({ toast: { message: '고치지 못했습니다: a', seq: 2 } }),
    );
    expect(screen.getByTestId('toast')).not.toBe(first);
  });
});
