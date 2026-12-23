import { ddlDialects, exportDdl } from '@erdmaker/core';
import { useMemo, useRef, useState } from 'react';
import {
  ddlFileName,
  dialectOf,
  guessDialect,
  readDdl,
  type Dialect,
} from '../../view/ddl';
import { useApp } from '../store-context';
import { Modal } from './Modal';

/** The most problems listed; the rest are counted. */
const ISSUES_SHOWN = 100;

const DIALECTS: readonly { value: Dialect; label: string }[] = [
  { value: 'postgresql', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL' },
];

/** The DDL dialog (ddl-screen): the open model's DDL, or a new model from one. */
export function DdlDialog() {
  const mode = useApp((state) => state.ddl);
  const loaded = useApp((state) => state.loaded !== null);
  if (mode === null) return null;
  return mode === 'export' && loaded ? <ExportDialog /> : <ImportDialog />;
}

function Segment<T extends string>({
  label,
  prefix,
  choices,
  value,
  onChoose,
}: {
  label: string;
  prefix: string;
  choices: readonly { value: T; label: string }[];
  value: T;
  onChoose(value: T): void;
}) {
  return (
    <div className="radios segment" role="radiogroup" aria-label={label}>
      {choices.map((choice) => (
        <button
          key={choice.value}
          type="button"
          role="radio"
          className="radio"
          aria-checked={choice.value === value}
          data-testid={`${prefix}-${choice.value}`}
          onClick={() => onChoose(choice.value)}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

/** Export or import; only with a model open are there both. */
function Mode() {
  const mode = useApp((state) => state.ddl);
  const loaded = useApp((state) => state.loaded !== null);
  const setDdl = useApp((state) => state.setDdl);
  if (!loaded || mode === null) return null;
  return (
    <Segment<'export' | 'import'>
      label="할 일"
      prefix="ddl-mode"
      choices={[
        { value: 'export', label: '내보내기' },
        { value: 'import', label: '가져오기' },
      ]}
      value={mode}
      onChoose={(value) => setDdl(value)}
    />
  );
}

interface Problem {
  severity: 'error' | 'warning';
  message: string;
  line?: number;
  column?: number;
  /** Absent for a DDL text's own problems. */
  file?: string;
}

/** Errors first, each with its place. */
function Problems({ issues }: { issues: readonly Problem[] }) {
  if (issues.length === 0) return null;
  const sorted = [
    ...issues.filter(({ severity }) => severity === 'error'),
    ...issues.filter(({ severity }) => severity === 'warning'),
  ];
  return (
    <ul className="ddl-issues" data-testid="ddl-issues" tabIndex={0}>
      {sorted.slice(0, ISSUES_SHOWN).map((issue, k) => (
        <li key={k}>
          <span className={`ddl-${issue.severity}`}>
            {issue.severity === 'error' ? '오류' : '경고'}
          </span>{' '}
          {issue.message}{' '}
          <span className="ddl-place">
            {issue.file ??
              (issue.line === undefined
                ? ''
                : `${issue.line}줄 ${issue.column ?? 1}칸`)}
          </span>
        </li>
      ))}
      {sorted.length > ISSUES_SHOWN && (
        <li>그 밖에 {sorted.length - ISSUES_SHOWN}개</li>
      )}
    </ul>
  );
}

function ExportDialog() {
  const model = useApp((state) => state.loaded!.model);
  const setDdl = useApp((state) => state.setDdl);
  const [dialect, setDialect] = useState(() => dialectOf(model));
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const ddl = useMemo(
    () => exportDdl(model, ddlDialects[dialect]),
    [model, dialect],
  );
  const empty = ddl.text === '';

  const save = () => {
    const url = URL.createObjectURL(
      new Blob([ddl.text], { type: 'application/sql' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = ddlFileName(model, dialect);
    link.click();
    // Not at once: the browser reads it after the click.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const copy = () => {
    navigator.clipboard.writeText(ddl.text).then(
      () => setCopied('yes'),
      () => {
        // Refused: chosen, so Ctrl+C copies it.
        text.current?.select();
        setCopied('no');
      },
    );
  };

  return (
    <Modal testId="dialog-ddl" wide title="DDL" onEscape={() => setDdl(null)}>
      <div className="ddl-bar">
        <Mode />
        <Segment
          label="DBMS"
          prefix="ddl-dialect"
          choices={DIALECTS}
          value={dialect}
          onChoose={(value) => {
            setDialect(value);
            setCopied(null);
          }}
        />
      </div>
      {empty ? (
        <p className="dialog-text" data-testid="ddl-refused">
          오류가 있어 DDL을 만들지 못했습니다. 아래를 고친 뒤 다시 여세요.
        </p>
      ) : (
        <>
          <textarea
            ref={text}
            className="input ddl-text"
            data-testid="ddl-text"
            aria-label="DDL"
            readOnly
            value={ddl.text}
          />
          <p className="dialog-note" data-testid="ddl-counts">
            테이블 {ddl.counts.tables} · 컬럼 {ddl.counts.columns} · 외래 키{' '}
            {ddl.counts.foreignKeys} · 인덱스 {ddl.counts.indexes}
          </p>
        </>
      )}
      <Problems issues={ddl.issues} />
      <div className="dialog-actions">
        <span role="status" className="ddl-status">
          {copied === 'yes'
            ? '복사했습니다'
            : copied === 'no'
              ? 'Ctrl+C로 복사하세요'
              : ''}
        </span>
        {!empty && (
          <>
            <button
              type="button"
              className="button primary"
              data-testid="ddl-download"
              onClick={save}
            >
              파일로 받기
            </button>
            <button
              type="button"
              className="button"
              data-testid="ddl-copy"
              onClick={copy}
            >
              복사
            </button>
          </>
        )}
        <button
          type="button"
          className="button"
          data-testid="ddl-close"
          onClick={() => setDdl(null)}
        >
          닫기
        </button>
      </div>
    </Modal>
  );
}

function ImportDialog() {
  const setDdl = useApp((state) => state.setDdl);
  const createModel = useApp((state) => state.createModel);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [dialect, setDialect] = useState<Dialect>('postgresql');
  const [read, setRead] = useState<ReturnType<typeof readDdl> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  /** Anything given anew makes what was read stale. */
  const again = () => {
    setRead(null);
    setProblem(null);
  };

  const take = async (chosen: File) => {
    again();
    try {
      const given = new TextDecoder('utf-8', { fatal: true }).decode(
        await chosen.arrayBuffer(),
      );
      setText(given);
      setDialect(guessDialect(given));
      setName((now) => now || chosen.name.replace(/\.[^.]*$/, ''));
    } catch (error) {
      setProblem(
        error instanceof TypeError
          ? 'UTF-8 글이 아닙니다. UTF-8로 저장한 뒤 다시 고르세요.'
          : '파일을 읽지 못했습니다.',
      );
    }
  };
  const create = async () => {
    if (read?.model === undefined || writing) return;
    setProblem(null);
    setWriting(true);
    // No await before it: the folder picker needs this click's activation.
    const result = await createModel(read.model);
    setWriting(false);
    if (!result.ok && result.reason !== 'cancelled') setProblem(result.message);
  };
  const close = () => {
    if (!writing) setDdl(null);
  };

  return (
    <Modal testId="dialog-ddl" wide title="DDL" onEscape={close}>
      <div className="ddl-bar">
        <Mode />
        <Segment
          label="DBMS"
          prefix="ddl-dialect"
          choices={DIALECTS}
          value={dialect}
          onChoose={(value) => {
            setDialect(value);
            again();
          }}
        />
        <button
          type="button"
          className="button"
          data-testid="ddl-file"
          onClick={() => file.current?.click()}
        >
          파일 고르기
        </button>
        <input
          ref={file}
          type="file"
          accept=".sql,.ddl,.txt"
          hidden
          data-testid="ddl-file-input"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // The same file chosen again is read again.
            event.target.value = '';
            if (chosen !== undefined) void take(chosen);
          }}
        />
      </div>
      <textarea
        className="input ddl-text"
        data-testid="ddl-input"
        aria-label="가져올 DDL"
        placeholder="CREATE TABLE …"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          again();
        }}
      />
      <label className="ddl-name">
        <span className="field-label">모델 이름</span>
        <input
          className="input"
          data-testid="ddl-model-name"
          value={name}
          placeholder="model"
          onChange={(event) => {
            setName(event.target.value);
            again();
          }}
        />
      </label>
      {read !== null && (
        <>
          <p className="dialog-text" data-testid="ddl-counts" role="status">
            {read.model === undefined
              ? '가져올 수 없습니다.'
              : `엔터티 ${read.counts.entities} · 속성 ${read.counts.attributes} · 관계 ${read.counts.relationships} · 주제영역 ${read.counts.subjectAreas}`}
            {read.counts.statements.unparsed +
              read.counts.statements.unsupported >
              0 &&
              ` · 읽지 못한 문장 ${read.counts.statements.unparsed + read.counts.statements.unsupported}`}
          </p>
          <Problems issues={read.issues} />
        </>
      )}
      {problem !== null && (
        <p className="field-error" role="alert" data-testid="ddl-problem">
          {problem}
        </p>
      )}
      <div className="dialog-actions">
        {read?.model === undefined ? (
          <button
            type="button"
            className="button primary"
            data-testid="ddl-read"
            disabled={text.trim() === ''}
            onClick={() => {
              setProblem(null);
              setRead(readDdl(text, dialect, name));
            }}
          >
            내용 확인
          </button>
        ) : (
          <button
            type="button"
            className="button primary"
            data-testid="ddl-create"
            aria-disabled={writing ? true : undefined}
            onClick={() => void create()}
          >
            {writing ? '만드는 중' : '빈 폴더를 골라 만들기'}
          </button>
        )}
        <button
          type="button"
          className="button"
          data-testid="ddl-close"
          aria-disabled={writing ? true : undefined}
          onClick={close}
        >
          닫기
        </button>
      </div>
    </Modal>
  );
}
