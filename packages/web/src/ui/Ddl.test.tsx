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
import { dbmlDialect, guessDialect, isDbml } from '../view/ddl';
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
    expect(by('ddl-issues').textContent).toContain(
      '검증 오류가 있어 내보내지 않습니다',
    );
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

  /** A file whose bytes come when they are let go. */
  function slow(name: string, content: string) {
    const file = new File([content], name);
    let go = () => undefined as void;
    const bytes = new Promise<ArrayBuffer>((resolve) => {
      go = () => resolve(new TextEncoder().encode(content).buffer);
    });
    file.arrayBuffer = () => bytes;
    return { file, go: () => go() };
  }

  test('while a file is read the text before it cannot be made, and only the last file chosen counts', async () => {
    atStart();
    fireEvent.click(by('open-ddl'));
    type('ddl-input', SQL);
    const give = (file: File) =>
      fireEvent.change(by('ddl-file-input'), { target: { files: [file] } });
    const [a, b] = [
      slow('a.sql', 'CREATE TABLE from_a (id int);'),
      slow('b.sql', 'CREATE TABLE from_b (id int);'),
    ];
    give(a.file);
    expect((by('ddl-read') as HTMLButtonElement).disabled).toBe(true);
    give(b.file);
    b.go();
    await waitFor(() => expect(text('ddl-input')).toContain('from_b'));
    a.go();
    await a.file.arrayBuffer();
    await Promise.resolve();
    expect(text('ddl-input')).toContain('from_b');
    expect(by('ddl-read')).toBeTruthy();
    expect((by('ddl-read') as HTMLButtonElement).disabled).toBe(false);
  });

  test('while the folder is written the dialog stays on the import', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    fireEvent.click(by('open-ddl'));
    fireEvent.click(by('ddl-mode-import'));
    type('ddl-input', SQL);
    fireEvent.click(by('ddl-read'));
    h.picks.push(null);
    fireEvent.click(by('ddl-create'));
    fireEvent.click(by('ddl-mode-export'));
    expect(h.store.getState().ddl).toBe('import');
    await waitFor(() =>
      expect(by('ddl-create').textContent).toBe('빈 폴더를 골라 만들기'),
    );
    fireEvent.click(by('ddl-mode-export'));
    expect(h.store.getState().ddl).toBe('export');
  });

  test('the template chosen stays over a look at another format; none is written while one is read', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    fireEvent.click(by('open-ddl'));
    fireEvent.click(by('ddl-format-excel'));
    const own = slow('own.xlsx', 'x');
    fireEvent.change(by('excel-template-input'), {
      target: { files: [own.file] },
    });
    expect(by('ddl-download').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(by('ddl-format-image'));
    own.go();
    await own.file.arrayBuffer();
    fireEvent.click(by('ddl-format-excel'));
    await waitFor(() =>
      expect(by('excel-template').textContent).toContain('own.xlsx'),
    );
    expect(by('ddl-download').getAttribute('aria-disabled')).toBeNull();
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

describe('DBML·Mermaid·엑셀 (F15)', () => {
  /** What the browser is given to save. */
  function saved() {
    const files: { name: string; blob: Blob }[] = [];
    let last: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      last = blob as Blob;
      return 'blob:x';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      files.push({ name: this.download, blob: last! });
    });
    return files;
  }
  afterEach(() => vi.restoreAllMocks());

  test('the open model as DBML and as Mermaid with either names', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    const files = saved();
    fireEvent.click(by('open-ddl'));
    fireEvent.click(by('ddl-format-dbml'));
    expect(text('ddl-text')).toContain('Table CUSTOMER {');
    expect(by('ddl-counts').textContent).toContain('테이블 10');
    fireEvent.click(by('ddl-download'));
    fireEvent.click(by('ddl-format-mermaid'));
    expect(screen.queryByTestId('ddl-dialect-mysql')).toBeNull();
    expect(text('ddl-text')).toContain('["고객"]');
    fireEvent.click(by('ddl-names-physical'));
    expect(text('ddl-text')).toContain('["CUSTOMER"]');
    fireEvent.click(by('ddl-download'));
    expect(files.map(({ name }) => name)).toEqual(['shop.dbml', 'shop.mmd']);
  });

  test('the workbook: the built-in template, a chosen one, and one that is none', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    const files = saved();
    fireEvent.click(by('open-ddl'));
    fireEvent.click(by('ddl-format-excel'));
    fireEvent.click(by('ddl-download'));
    expect(by('dialog-ddl').textContent).toContain(
      '테이블 10개, 컬럼 35개를 담았습니다',
    );
    fireEvent.click(by('excel-template-download'));
    expect(files.map(({ name }) => name)).toEqual([
      'shop.xlsx',
      'erdmaker-template.xlsx',
    ]);
    const give = (file: File) =>
      fireEvent.change(by('excel-template-input'), {
        target: { files: [file] },
      });
    give(new File(['x'], 'bad.xlsx'));
    await waitFor(() =>
      expect(by('excel-template').textContent).toContain('bad.xlsx'),
    );
    fireEvent.click(by('ddl-download'));
    expect(by('ddl-issues').textContent).toContain('.xlsx 파일이 아닙니다');
    expect(files).toHaveLength(2);
    give(new File([files[1]!.blob], 'own.xlsx'));
    await waitFor(() =>
      expect(by('excel-template').textContent).toContain('own.xlsx'),
    );
    expect(screen.queryByTestId('ddl-issues')).toBeNull();
    fireEvent.click(by('ddl-download'));
    expect(files).toHaveLength(3);
    fireEvent.click(by('excel-template-reset'));
    expect(by('excel-template').textContent).toContain('기본 서식');
  });

  test('a DBML file is known, read in the DBMS it names, and made', async () => {
    const h = atStart();
    fireEvent.click(by('open-ddl'));
    fireEvent.change(by('ddl-file-input'), {
      target: {
        files: [
          new File(
            [
              "Project p { database_type: 'MySQL' }\nTable team { id int [pk] }\n",
            ],
            'team.dbml',
          ),
        ],
      },
    });
    await waitFor(() => expect(text('ddl-input')).toContain('Table team'));
    expect(by('ddl-format-dbml').getAttribute('aria-checked')).toBe('true');
    expect(by('ddl-dialect-mysql').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(by('ddl-read'));
    expect(by('ddl-counts').textContent).toContain('엔터티 1');
    const root = fakeHandle('team');
    h.adapters.set(root, createMemoryFileSystem({}));
    h.picks.push(root);
    fireEvent.click(by('ddl-create'));
    await waitFor(() => expect(h.store.getState().status).toBe('ready'));
    expect(h.store.getState().loaded!.model.entities).toHaveLength(1);
  });

  test('isDbml and dbmlDialect', () => {
    expect(isDbml('// x\nTable a.b as c {\n')).toBe(true);
    expect(isDbml(SQL)).toBe(false);
    expect(isDbml('CREATE TABLE `a` (b int);')).toBe(false);
    expect(dbmlDialect("Project { database_type: 'MariaDB' }")).toBe('mysql');
    expect(dbmlDialect('Table a { id int }')).toBe('postgresql');
    expect(
      dbmlDialect(
        "// database_type: 'MySQL'\nProject p { database_type: 'PostgreSQL' }",
      ),
    ).toBe('postgresql');
  });
});

test('guessDialect: a backtick or an engine is MySQL', () => {
  expect(guessDialect('CREATE TABLE `a` (b int)')).toBe('mysql');
  expect(guessDialect('CREATE TABLE a (b int) ENGINE = InnoDB')).toBe('mysql');
  expect(guessDialect(SQL)).toBe('postgresql');
});

describe('그림과 HTML 뷰어 (F16)', () => {
  test('the picture starts from the screen, and says when there is nothing to draw', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    fireEvent.click(by('open-ddl'));
    fireEvent.click(by('ddl-format-image'));
    expect((by('image-tab') as HTMLSelectElement).value).toBe(
      h.store.getState().activeTab,
    );
    expect(by('image-names-logical').getAttribute('aria-checked')).toBe('true');
    expect(by('image-size').textContent).toMatch(/\d+ × \d+/);
    fireEvent.click(by('ddl-format-html'));
    expect(by('viewer-note').textContent).toContain('정의');
  });
});
