import {
  docsTemplate,
  exportDocs,
  type ReadonlyModel,
  type WorkbookSheet,
} from '@erdmaker/core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { KIND_LABEL, type DictionaryKind } from '../../view/dictionary';
import {
  choiceAt,
  choiceIn,
  guessChoices,
  IMPORT_KINDS,
  importFields,
  planImport,
  readSheets,
  type SheetsRead,
  tooLarge,
  type ImportChoice,
  type ImportChoices,
  type ImportPlan,
  type ImportState,
} from '../../view/dictionary-import';
import { Check } from '../right/Check';
import { canEdit } from '../right/editable';
import { useApp } from '../store-context';
import { download, today, XLSX } from './Ddl';
import { Modal } from './Modal';

const STATE_TEXT: Record<ImportState, string> = {
  add: '추가',
  update: '고침',
  same: '같음',
  skip: '건너뜀',
  error: '오류',
};

/** The most rows listed; the rest are counted. */
const SHOWN = 200;
/** The most one `batch` holds. */
const LIMIT = 20_000;

interface Read {
  name: string;
  sheets: WorkbookSheet[];
  encoding?: string;
}

/** The dictionary to a workbook and back (`docs/specs/dictionary-import.md`). */
export function DictionaryDialog() {
  const model = useApp((state) => state.loaded!.model);
  const editable = useApp(canEdit);
  const setDdl = useApp((state) => state.setDdl);
  const execute = useApp((state) => state.execute);
  const [read, setRead] = useState<Read | null>(null);
  const [choices, setChoices] = useState<ImportChoices | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const asked = useRef(0);
  // Gone with its model: what waits then must not go to another.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const plan = useMemo(
    () =>
      read === null || choices === null
        ? null
        : planImport(model, read.sheets, choices, overwrite),
    [model, read, choices, overwrite],
  );
  const count = plan === null ? 0 : plan.counts.add + plan.counts.update;
  const large = useMemo(() => plan !== null && tooLarge(plan), [plan]);

  const take = async (file: File) => {
    asked.current += 1;
    const mine = asked.current;
    // What the file before said goes: this one may not be read.
    setProblem(null);
    setRead(null);
    setChoices(null);
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      if (mine === asked.current) setProblem('파일을 읽지 못했습니다.');
      return;
    }
    if (mine !== asked.current) return;
    let found: SheetsRead;
    try {
      found = readSheets(file.name, bytes);
    } catch {
      // A cell of tens of millions of letters, for one.
      setProblem('파일을 읽지 못했습니다.');
      return;
    }
    if ('error' in found) {
      setProblem(found.error);
      return;
    }
    if (found.sheets.every(({ rows }) => rows.length === 0)) {
      setProblem('빈 파일입니다.');
      return;
    }
    setRead({ name: file.name, ...found });
    setChoices(guessChoices(found.sheets));
  };
  const save = () => {
    const { bytes } = exportDocs(model, {
      template: docsTemplate('dictionary'),
      date: today(),
      readBack: true,
    });
    download(
      bytes as BlobPart,
      XLSX,
      `${model.manifest?.data.id ?? 'model'}-dictionary.xlsx`,
    );
  };
  const apply = async () => {
    const command = plan?.command ?? null;
    if (command === null || busy || !editable || count > LIMIT || large) return;
    setBusy(true);
    // Drawn before a large batch holds the page.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!here.current) return;
    const result = await execute(command);
    setBusy(false);
    // Refused: the toast says why, and the choices stay.
    if (result.ok) setDdl(null);
  };
  const close = () => {
    if (!busy) setDdl(null);
  };

  return (
    <Modal
      testId="dialog-dictionary"
      wide
      title="사전 주고받기"
      onEscape={close}
    >
      {read === null || choices === null || plan === null ? (
        <>
          <p className="dialog-text">
            단어, 도메인, 용어를 엑셀(.xlsx)이나 CSV 파일에서 가져옵니다. 회사
            양식이면 다음 화면에서 어느 열이 무엇인지 고릅니다.
          </p>
          <p className="dialog-note">
            양식이 없으면 지금 사전을 받아 고친 뒤 다시 고르세요. 사전이 비어
            있으면 머리글만 있는 빈 양식입니다.
          </p>
        </>
      ) : (
        <>
          <p className="dialog-text" data-testid="import-file">
            {read.name}
            {read.encoding !== undefined && ` (${read.encoding}로 읽음)`}
          </p>
          {IMPORT_KINDS.map((kind) => (
            <Source
              key={kind}
              kind={kind}
              sheets={read.sheets}
              choice={choices[kind]}
              onChoose={(choice) => setChoices({ ...choices, [kind]: choice })}
            />
          ))}
          <label className="merge-row">
            <Check
              data-testid="import-overwrite"
              checked={overwrite}
              aria-label="이름이 같은 것을 파일대로 고치기"
              locked={false}
              onToggle={setOverwrite}
            />
            이름이 같은 것을 파일대로 고치기. 빈 칸은 그대로 둡니다.
          </label>
          <Result plan={plan} model={model} />
          {count > LIMIT && (
            <p className="field-error" role="alert">
              한 번에 {LIMIT.toLocaleString()}건까지 넣을 수 있습니다. 파일을
              나눠 주세요.
            </p>
          )}
          {large && count <= LIMIT && (
            <p className="field-error" role="alert">
              한 번에 넣기에는 글이 너무 많습니다. 파일을 나눠 주세요.
            </p>
          )}
        </>
      )}
      {problem !== null && (
        <p className="field-error" role="alert" data-testid="import-problem">
          {problem}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv,.tsv,.txt"
        hidden
        data-testid="import-input"
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          // The same file chosen again is read again.
          event.target.value = '';
          if (chosen !== undefined) void take(chosen);
        }}
      />
      <div className="dialog-actions">
        <button
          type="button"
          className="button"
          data-testid="dictionary-export"
          onClick={save}
        >
          지금 사전 받기
        </button>
        <button
          type="button"
          className={read === null ? 'button primary' : 'button'}
          data-testid="import-choose"
          onClick={() => {
            if (!busy) input.current?.click();
          }}
        >
          {read === null ? '파일 고르기' : '다른 파일'}
        </button>
        {plan !== null && (
          <button
            type="button"
            className="button primary"
            data-testid="import-apply"
            disabled={!editable || count === 0 || count > LIMIT || large}
            onClick={() => void apply()}
          >
            {busy ? '넣는 중' : `${count.toLocaleString()}건 넣기`}
          </button>
        )}
        <button
          type="button"
          className="button"
          data-testid="import-close"
          onClick={close}
        >
          닫기
        </button>
      </div>
    </Modal>
  );
}

/** `A` for 0. */
const letter = (column: number): string =>
  (column >= 26 ? letter(Math.floor(column / 26) - 1) : '') +
  String.fromCharCode(65 + (column % 26));

/** Where one kind is read from: its sheet, its row of heads and its columns. */
function Source({
  kind,
  sheets,
  choice,
  onChoose,
}: {
  kind: DictionaryKind;
  sheets: readonly WorkbookSheet[];
  choice: ImportChoice | null;
  onChoose: (choice: ImportChoice | null) => void;
}) {
  const label = KIND_LABEL[kind];
  const sheet = choice === null ? undefined : sheets[choice.sheet]!;
  const heads =
    sheet?.rows.find(({ number }) => number === choice!.head)?.cells ?? [];
  const used = new Set(Object.values(choice?.columns ?? {}));
  const unused = heads.filter(
    (head, at) =>
      head.trim() !== '' &&
      !/^(?:no\.?|번호|순번)$/i.test(head.trim()) &&
      !used.has(at),
  );
  const width = Math.max(
    0,
    ...(sheet?.rows.slice(0, 100).map(({ cells }) => cells.length) ?? []),
  );
  return (
    <fieldset className="import-source" data-testid={`import-${kind}`}>
      <legend className="field-label">{label}</legend>
      <div className="import-where">
        <select
          className="input"
          data-testid={`import-${kind}-sheet`}
          aria-label={`${label} 시트`}
          value={choice?.sheet ?? ''}
          onChange={({ target: { value } }) =>
            onChoose(
              value === '' ? null : choiceIn(sheets, Number(value), kind),
            )
          }
        >
          <option value="">가져오지 않음</option>
          {sheets.map(({ name }, at) => (
            <option key={at} value={at}>
              {name}
            </option>
          ))}
        </select>
        {choice !== null && (
          <label>
            머리글 행{' '}
            <input
              className="input"
              type="number"
              min={1}
              data-testid={`import-${kind}-head`}
              value={choice.head}
              onChange={({ target: { value } }) => {
                const head = Number(value);
                if (Number.isInteger(head) && head > 0) {
                  onChoose(choiceAt(sheets, choice, head, kind));
                }
              }}
            />
          </label>
        )}
      </div>
      {choice !== null && (
        <Columns
          key={`${choice.sheet}/${choice.head}`}
          open={choice.columns.name === undefined}
        >
          <summary data-testid={`import-${kind}-more`}>
            열 고르기: {used.size}개 이음
            {unused.length > 0 && ` · 쓰지 않는 열: ${unused.join(', ')}`}
          </summary>
          <div className="import-columns">
            {importFields(kind).map(([field, name]) => (
              <label key={field}>
                <span>{name}</span>
                <select
                  className="input"
                  data-testid={`import-${kind}-${field}`}
                  aria-label={`${label}의 ${name} 열`}
                  value={choice.columns[field] ?? ''}
                  onChange={({ target: { value } }) => {
                    const columns = { ...choice.columns };
                    if (value === '') delete columns[field];
                    else columns[field] = Number(value);
                    onChoose({ ...choice, columns });
                  }}
                >
                  <option value="">없음</option>
                  {Array.from({ length: width }, (_, at) => (
                    <option key={at} value={at}>
                      {letter(at)} {heads[at] ?? ''}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </Columns>
      )}
      {choice !== null && choice.columns.name === undefined && (
        <p className="field-error" role="alert">
          이름이 든 열을 고르세요.
        </p>
      )}
    </fieldset>
  );
}

/** The columns to choose, folded unless the heads did not say which the name is. */
function Columns({ open, children }: { open: boolean; children: ReactNode }) {
  // As it was at first: a name chosen does not fold it under the hand.
  const [first] = useState(open);
  return <details open={first}>{children}</details>;
}

/** What the import would do: the counts, the problems first, then what it adds and changes. */
function Result({ plan, model }: { plan: ImportPlan; model: ReadonlyModel }) {
  const { counts, rows } = plan;
  const listed = (['error', 'update', 'add'] as const).flatMap((state) =>
    rows.filter((row) => row.state === state),
  );
  const shared = model.dictionaries.some(
    ({ file }) => model.dir !== '' && !file.startsWith(`${model.dir}/`),
  );
  return (
    <>
      <p className="dialog-text" data-testid="import-counts" role="status">
        추가 {counts.add} · 고침 {counts.update} · 같음 {counts.same} · 건너뜀{' '}
        {counts.skip} · 오류 {counts.error}
      </p>
      {counts.skip > 0 && (
        <p className="dialog-note">
          건너뛴 것은 사전에 이미 있고 내용이 다릅니다.
        </p>
      )}
      {counts.error > 0 && (
        <p className="dialog-note">오류가 있는 줄은 빼고 넣습니다.</p>
      )}
      {shared && (
        <p className="dialog-note">
          모델 폴더 밖의 공용 사전입니다. 다른 모델에도 바뀝니다.
        </p>
      )}
      {listed.length > 0 && (
        <ul
          className="ddl-issues"
          data-testid="import-rows"
          tabIndex={0}
          aria-label="가져올 줄"
        >
          {listed.slice(0, SHOWN).map(({ kind, sheet, row, ...one }) => (
            <li key={`${kind}/${row}`}>
              <span className={one.state === 'error' ? 'ddl-error' : undefined}>
                {STATE_TEXT[one.state]}
              </span>{' '}
              {KIND_LABEL[kind]} {one.name}
              {one.message !== undefined && ` — ${one.message}`}{' '}
              <span className="ddl-place">
                {sheet} {row}행
              </span>
            </li>
          ))}
          {listed.length > SHOWN && (
            <li>그 밖에 {(listed.length - SHOWN).toLocaleString()}개</li>
          )}
        </ul>
      )}
    </>
  );
}
