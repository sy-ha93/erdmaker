import { docsTemplate, exportDocs } from '@erdmaker/core';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
  dbmlDialect,
  dialectOf,
  exportFileName,
  exportText,
  guessDialect,
  isDbml,
  readText,
  type Dialect,
  type Format,
  type ReadText,
} from '../../view/ddl';
import { useApp } from '../store-context';
import { Modal } from './Modal';

/** The most problems listed; the rest are counted. */
const ISSUES_SHOWN = 100;

const DIALECTS: readonly { value: Dialect; label: string }[] = [
  { value: 'postgresql', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL' },
];

const TEXT_FORMATS = [
  { value: 'ddl', label: 'DDL' },
  { value: 'dbml', label: 'DBML' },
] as const;
const FORMATS = [
  ...TEXT_FORMATS,
  { value: 'mermaid', label: 'Mermaid' },
  { value: 'excel', label: '엑셀' },
] as const;
const FORMAT_LABEL: Record<Format, string> = {
  ddl: 'DDL',
  dbml: 'DBML',
  mermaid: 'Mermaid',
  excel: '엑셀',
};

const TITLE = '내보내기·가져오기';

const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Gives `content` to the browser as a file to save. */
function download(content: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Not at once: the browser reads it after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The export and import dialog (ddl-screen, F15): the open model as a file, or a new model from one. */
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
  const shown = useApp((state) => state.names);
  const [format, setFormat] = useState<Format>('ddl');
  const [dialect, setDialect] = useState(() => dialectOf(model));
  const [names, setNames] = useState<'logical' | 'physical'>(shown);
  const bar = (
    <div className="ddl-bar">
      <Mode />
      <Segment<Format>
        label="형식"
        prefix="ddl-format"
        choices={FORMATS}
        value={format}
        onChoose={setFormat}
      />
      {format === 'mermaid' ? (
        <Segment<'logical' | 'physical'>
          label="이름"
          prefix="ddl-names"
          choices={[
            { value: 'logical', label: '논리명' },
            { value: 'physical', label: '물리명' },
          ]}
          value={names}
          onChoose={setNames}
        />
      ) : (
        <Segment<Dialect>
          label="DBMS"
          prefix="ddl-dialect"
          choices={DIALECTS}
          value={dialect}
          onChoose={setDialect}
        />
      )}
    </div>
  );
  return format === 'excel' ? (
    <ExcelExport bar={bar} dialect={dialect} />
  ) : (
    <TextExport
      // What was copied was another text.
      key={`${format}/${dialect}/${names}`}
      bar={bar}
      format={format}
      dialect={dialect}
      names={names}
    />
  );
}

function TextExport({
  bar,
  format,
  dialect,
  names,
}: {
  bar: ReactNode;
  format: Exclude<Format, 'excel'>;
  dialect: Dialect;
  names: 'logical' | 'physical';
}) {
  const model = useApp((state) => state.loaded!.model);
  const setDdl = useApp((state) => state.setDdl);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const { text, issues, counts } = useMemo(
    () => exportText(model, format, dialect, names),
    [model, format, dialect, names],
  );
  const label = FORMAT_LABEL[format];
  const empty = text === '';

  const copy = () => {
    navigator.clipboard.writeText(text).then(
      () => setCopied('yes'),
      () => {
        // Refused: chosen, so Ctrl+C copies it.
        area.current?.select();
        setCopied('no');
      },
    );
  };

  return (
    <Modal testId="dialog-ddl" wide title={TITLE} onEscape={() => setDdl(null)}>
      {bar}
      {empty ? (
        <p className="dialog-text" data-testid="ddl-refused">
          오류가 있어 {label}을 만들지 못했습니다. 아래를 고친 뒤 다시 여세요.
        </p>
      ) : (
        <>
          <textarea
            ref={area}
            className="input ddl-text"
            data-testid="ddl-text"
            aria-label={label}
            readOnly
            value={text}
          />
          <p className="dialog-note" data-testid="ddl-counts">
            {counts === undefined
              ? '깃허브나 노션 문서의 mermaid 코드 블록에 붙여 넣으면 그림이 됩니다.'
              : `테이블 ${counts.tables} · 컬럼 ${counts.columns} · 외래 키 ${counts.foreignKeys} · 인덱스 ${counts.indexes}`}
          </p>
        </>
      )}
      <Problems issues={issues} />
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
              onClick={() =>
                download(
                  text,
                  format === 'ddl' ? 'application/sql' : 'text/plain',
                  exportFileName(model, format, dialect),
                )
              }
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

/** The definitions and the glossary as a workbook, in the built-in template or a chosen one (F15). */
function ExcelExport({ bar, dialect }: { bar: ReactNode; dialect: Dialect }) {
  const model = useApp((state) => state.loaded!.model);
  const setDdl = useApp((state) => state.setDdl);
  const [template, setTemplate] = useState<{
    name: string;
    bytes: Uint8Array;
  } | null>(null);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [status, setStatus] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const take = async (chosen: File) => {
    setStatus('');
    try {
      const bytes = new Uint8Array(await chosen.arrayBuffer());
      setTemplate({ name: chosen.name, bytes });
      setProblems([]);
    } catch {
      setProblems(['파일을 읽지 못했습니다.']);
    }
  };
  const save = () => {
    const now = new Date();
    const two = (part: number) => String(part).padStart(2, '0');
    const { bytes, problems, counts } = exportDocs(model, {
      dialect,
      date: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`,
      ...(template === null ? {} : { template: template.bytes }),
    });
    setProblems(
      problems.map(({ sheet, cell, message }) =>
        [sheet, cell, message].filter((part) => part !== undefined).join(' · '),
      ),
    );
    if (bytes === undefined) {
      setStatus('');
      return;
    }
    download(bytes as BlobPart, XLSX, exportFileName(model, 'excel', dialect));
    setStatus(
      `테이블 ${counts.tables}개, 컬럼 ${counts.columns}개를 담았습니다`,
    );
  };

  return (
    <Modal testId="dialog-ddl" wide title={TITLE} onEscape={() => setDdl(null)}>
      {bar}
      <p className="dialog-text">
        테이블 정의서, 컬럼 정의서, 엔터티 정의서, 용어사전(용어·단어·도메인)을
        파일 하나로 만듭니다.
      </p>
      <div className="ddl-bar">
        <span className="dialog-note" data-testid="excel-template">
          서식: {template === null ? '기본 서식' : template.name}
        </span>
        <button
          type="button"
          className="button small"
          data-testid="excel-template-choose"
          onClick={() => file.current?.click()}
        >
          서식 파일 고르기
        </button>
        {template !== null && (
          <button
            type="button"
            className="button small"
            data-testid="excel-template-reset"
            onClick={() => {
              setTemplate(null);
              setProblems([]);
            }}
          >
            기본 서식으로
          </button>
        )}
        <button
          type="button"
          className="button small"
          data-testid="excel-template-download"
          onClick={() =>
            download(docsTemplate() as BlobPart, XLSX, 'erdmaker-template.xlsx')
          }
        >
          기본 서식 받기
        </button>
        <input
          ref={file}
          type="file"
          accept=".xlsx"
          hidden
          data-testid="excel-template-input"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = '';
            if (chosen !== undefined) void take(chosen);
          }}
        />
      </div>
      <p className="dialog-note">
        기본 서식을 받아 엑셀에서 색과 열을 고치고, 그 파일을 고르면 그 모양으로
        나옵니다.
      </p>
      <Problems
        issues={problems.map((message) => ({ severity: 'error', message }))}
      />
      <div className="dialog-actions">
        <span role="status" className="ddl-status">
          {status}
        </span>
        <button
          type="button"
          className="button primary"
          data-testid="ddl-download"
          onClick={save}
        >
          엑셀로 받기
        </button>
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
  const [format, setFormat] = useState<'ddl' | 'dbml'>('ddl');
  const [dialect, setDialect] = useState<Dialect>('postgresql');
  const [read, setRead] = useState<ReadText | null>(null);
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
      const dbml = /\.dbml$/i.test(chosen.name) || isDbml(given);
      setFormat(dbml ? 'dbml' : 'ddl');
      setDialect(dbml ? dbmlDialect(given) : guessDialect(given));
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
    <Modal testId="dialog-ddl" wide title={TITLE} onEscape={close}>
      <div className="ddl-bar">
        <Mode />
        <Segment<'ddl' | 'dbml'>
          label="형식"
          prefix="ddl-format"
          choices={TEXT_FORMATS}
          value={format}
          onChoose={(value) => {
            setFormat(value);
            again();
          }}
        />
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
          accept=".sql,.ddl,.dbml,.txt"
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
        aria-label={`가져올 ${FORMAT_LABEL[format]}`}
        placeholder={format === 'ddl' ? 'CREATE TABLE …' : 'Table … {'}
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
            {read.skipped > 0 && ` · 읽지 못한 문장 ${read.skipped}`}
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
              setRead(readText(text, format, dialect, name));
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
