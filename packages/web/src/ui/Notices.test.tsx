import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { NOTICE_KINDS, type Notice } from '../state/notices';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
import { Notices } from './Notices';

afterEach(tearDownApps);

const ALL: Notice[] = [
  { kind: 'dictionary', paths: ['../dictionary'] },
  { kind: 'notation' },
  { kind: 'reload-error', reason: 'boom' },
  { kind: 'folder-lost' },
  { kind: 'model-moved', from: 'old', to: '쇼핑몰' },
  { kind: 'url', target: 'area' },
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

  test('only dictionary and folder-lost have an action', async () => {
    await shown(ALL);
    const actions = NOTICE_KINDS.filter(
      (kind) => screen.queryByTestId(`notice-${kind}-action`) !== null,
    );
    expect(actions).toEqual(['dictionary', 'folder-lost']);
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
    expect(text('reload-error')).toBe('폴더를 다시 읽지 못했다: boom');
    expect(text('folder-lost')).toBe('폴더에 접근할 수 없다');
    expect(text('model-moved')).toBe(
      '모델 폴더 old을 찾지 못해 쇼핑몰를 엽니다',
    );
    expect(text('url')).toBe('주소가 가리키는 주제영역를 찾지 못했다');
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

  test('no band, no status region', async () => {
    await shown([]);
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('the url band names a model or an entity', async () => {
    const h = await shown([{ kind: 'url', target: 'model' }]);
    expect(screen.getByTestId('notice-url').textContent).toContain(
      '주소가 가리키는 모델를 찾지 못했다',
    );
    change(() =>
      h.store.setState({ notices: [{ kind: 'url', target: 'entity' }] }),
    );
    expect(screen.getByTestId('notice-url').textContent).toContain(
      '주소가 가리키는 엔터티를 찾지 못했다',
    );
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
