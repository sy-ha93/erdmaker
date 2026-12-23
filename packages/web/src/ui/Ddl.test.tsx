import {
  createMemoryFileSystem,
  loadModel,
  validateModel,
} from '@erdmaker/core';
import { fireEvent, screen, waitFor } from '@testing-library/react';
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
import { guessDialect } from '../view/ddl';
import { App } from './App';

vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);

const by = (id: string) => screen.getByTestId(id);
const text = (id: string) => (by(id) as HTMLTextAreaElement).value;
const type = (id: string, value: string) =>
  fireEvent.change(by(id), { target: { value } });

const SQL =
  'CREATE TABLE team (id bigint PRIMARY KEY, name varchar(40) NOT NULL);\n' +
  'CREATE TABLE member (id bigint PRIMARY KEY, team_id bigint REFERENCES team (id));\n';

/** The app at the start screen. */
function atStart() {
  const h = setUpController();
  openedApps.push(h);
  renderWith(h, <App store={h.store} />);
  return h;
}

describe('DDL 내보내기 (ddl-screen)', () => {
  test("the open model's DDL in its first target's dialect, then in the other", async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    fireEvent.click(by('open-ddl'));
    expect(text('ddl-text')).toContain('-- dialect: postgresql');
    expect(by('ddl-counts').textContent).toContain('테이블 10');
    fireEvent.click(by('ddl-dialect-mysql'));
    expect(text('ddl-text')).toContain('-- dialect: mysql');
    fireEvent.keyDown(by('dialog-ddl'), { key: 'Escape' });
    expect(screen.queryByTestId('dialog-ddl')).toBeNull();
  });

  test('a model with an error gives the reasons and nothing to save', async () => {
    const files = example();
    files['entities/tag.yaml'] = files['entities/tag.yaml']!.replace(
      /domain: .*/,
      'domain: nowhere',
    );
    const h = await openApp(files);
    renderWith(h, <App store={h.store} />);
    fireEvent.click(by('open-ddl'));
    expect(by('ddl-refused')).toBeTruthy();
    expect(by('ddl-issues').textContent).toContain('오류');
    expect(screen.queryByTestId('ddl-download')).toBeNull();
  });
});

describe('DDL 가져오기 (ddl-screen)', () => {
  test('from the start screen: read, written in the empty folder chosen, and opened', async () => {
    const h = atStart();
    fireEvent.click(by('open-ddl'));
    expect(screen.queryByTestId('ddl-mode-export')).toBeNull();
    type('ddl-input', SQL);
    type('ddl-model-name', '팀 관리');
    fireEvent.click(by('ddl-read'));
    expect(by('ddl-counts').textContent).toContain('엔터티 2');
    expect(by('ddl-counts').textContent).toContain('관계 1');

    const root = fakeHandle('teams');
    const fs = createMemoryFileSystem({});
    h.adapters.set(root, fs);
    h.picks.push(root);
    fireEvent.click(by('ddl-create'));
    await waitFor(() => expect(h.store.getState().status).toBe('ready'));
    expect(screen.queryByTestId('dialog-ddl')).toBeNull();
    expect(h.store.getState().loaded!.model.entities).toHaveLength(2);
    const { model } = await loadModel(fs, '');
    expect(model.manifest!.data.name).toBe('팀 관리');
    expect(validateModel(model)).toEqual([]);
  });

  test('a folder that holds anything is refused and left as it is; no folder chosen changes nothing', async () => {
    const h = atStart();
    fireEvent.click(by('open-ddl'));
    type('ddl-input', SQL);
    fireEvent.click(by('ddl-read'));
    const root = fakeHandle('full');
    const fs = createMemoryFileSystem({ '.keep': '' });
    h.adapters.set(root, fs);
    h.picks.push(root);
    fireEvent.click(by('ddl-create'));
    await waitFor(() =>
      expect(by('ddl-problem').textContent).toContain('빈 폴더가 아닙니다'),
    );
    expect(await fs.list('')).toEqual([{ name: '.keep', kind: 'file' }]);
    expect(h.store.getState().status).toBe('start');

    h.picks.push(null);
    fireEvent.click(by('ddl-create'));
    await waitFor(() => expect(screen.queryByTestId('ddl-problem')).toBeNull());
    await waitFor(() =>
      expect(by('ddl-create').textContent).toBe('빈 폴더를 골라 만들기'),
    );
    expect(by('dialog-ddl')).toBeTruthy();
  });

  test('a text with no table cannot be made; a change of the text asks to read again', () => {
    atStart();
    fireEvent.click(by('open-ddl'));
    type('ddl-input', 'SELECT 1;');
    fireEvent.click(by('ddl-read'));
    expect(by('ddl-counts').textContent).toContain('가져올 수 없습니다');
    expect(screen.queryByTestId('ddl-create')).toBeNull();
    type('ddl-input', SQL);
    expect(screen.queryByTestId('ddl-counts')).toBeNull();
    fireEvent.click(by('ddl-read'));
    expect(by('ddl-create')).toBeTruthy();
    fireEvent.click(by('ddl-dialect-mysql'));
    expect(by('ddl-read')).toBeTruthy();
  });

  test('a file gives its text, dialect and name; one not in UTF-8 is refused', async () => {
    atStart();
    fireEvent.click(by('open-ddl'));
    const give = (file: File) =>
      fireEvent.change(by('ddl-file-input'), { target: { files: [file] } });
    give(new File([new Uint8Array([0xb0, 0xa1])], 'old.sql'));
    await waitFor(() =>
      expect(by('ddl-problem').textContent).toContain('UTF-8'),
    );
    give(new File(['CREATE TABLE `a` (`b` int);'], 'my shop.sql'));
    await waitFor(() => expect(text('ddl-input')).toContain('`a`'));
    expect(text('ddl-model-name')).toBe('my shop');
    expect(by('ddl-dialect-mysql').getAttribute('aria-checked')).toBe('true');
  });

  test('with a model open the dialog turns to 가져오기, and the new model takes its place', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    fireEvent.click(by('open-ddl'));
    fireEvent.click(by('ddl-mode-import'));
    type('ddl-input', SQL);
    fireEvent.click(by('ddl-read'));
    const root = fakeHandle('teams');
    h.adapters.set(root, createMemoryFileSystem({}));
    h.picks.push(root);
    fireEvent.click(by('ddl-create'));
    await waitFor(() => expect(h.store.getState().folder?.name).toBe('teams'));
    change(() => undefined);
  });
});

test('guessDialect: a backtick or an engine is MySQL', () => {
  expect(guessDialect('CREATE TABLE `a` (b int)')).toBe('mysql');
  expect(guessDialect('CREATE TABLE a (b int) ENGINE = InnoDB')).toBe('mysql');
  expect(guessDialect(SQL)).toBe('postgresql');
});
