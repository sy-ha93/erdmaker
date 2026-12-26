import {
  docsTemplate,
  exportDocs,
  type DdlPrerequisites,
  type ReadonlyModel,
} from '@erdmaker/core';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { browserMeasure } from '../../export/measure';
import { pngOf, pngScale, printPicture } from '../../export/picture';
import { viewSvg } from '../../export/svg';
import { VIEWER_FILE, viewerPage } from '../../export/viewer-file';
import type { Level } from '../../state/memory';
import { ALL_TAB } from '../../state/tabs';
import { areasInTreeOrder } from '../../view/tree';
import { buildView } from '../../view/view';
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
  type TextFormat,
} from '../../view/ddl';
import {
  issueTarget,
  targetName,
  type IssueTarget,
} from '../../view/issue-target';
import { problemText, templateText } from '../../view/issue-text';
import { useGoToIssue } from '../go-to-issue';
import { Segment } from '../Segment';
import { useApp } from '../store-context';
import { DictionaryDialog } from './Dictionary';
import { MergeDialog } from './Merge';
import { Modal } from './Modal';
import { NewModelDialog } from './NewModel';

/** The most problems listed; the rest are counted. */
const ISSUES_SHOWN = 100;

export const DIALECTS: readonly { value: Dialect; label: string }[] = [
  { value: 'postgresql', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL' },
];

export const TEXT_FORMATS = [
  { value: 'ddl', label: 'DDL' },
  { value: 'dbml', label: 'DBML' },
] as const;
const FORMATS = [
  ...TEXT_FORMATS,
  { value: 'mermaid', label: 'Mermaid' },
  { value: 'excel', label: '엑셀' },
  { value: 'image', label: '그림' },
  { value: 'html', label: 'HTML 뷰어' },
] as const;
export const FORMAT_LABEL: Record<Format, string> = {
  ddl: 'DDL',
  dbml: 'DBML',
  mermaid: 'Mermaid',
  excel: '엑셀',
  image: '그림',
  html: 'HTML 뷰어',
};

export const TITLE = '내보내기·가져오기';

export const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Gives `content` to the browser as a file to save. */
export function download(content: BlobPart, type: string, name: string) {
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
  const dir = useApp(
    (state) => `${state.folder?.name ?? ''}/${state.model ?? ''}`,
  );
  const loaded = useApp((state) => state.loaded !== null);
  if (mode === null) return null;
  if (mode === 'new') return <NewModelDialog />;
  // Another model opened under it: what was read and chosen was for the one before.
  if (mode === 'merge' && loaded) return <MergeDialog key={dir} />;
  if (mode === 'dictionary' && loaded) return <DictionaryDialog key={dir} />;
  return mode === 'export' && loaded ? <ExportDialog /> : <ImportDialog />;
}

/** Export or import; only with a model open are there both. */
export function Mode({ locked = false }: { locked?: boolean }) {
  const mode = useApp((state) => state.ddl);
  const loaded = useApp((state) => state.loaded !== null);
  const setDdl = useApp((state) => state.setDdl);
  if (!loaded || mode === null || mode === 'new' || mode === 'dictionary') {
    return null;
  }
  return (
    <Segment<'export' | 'import' | 'merge'>
      label="할 일"
      prefix="ddl-mode"
      choices={[
        { value: 'export', label: '내보내기' },
        { value: 'import', label: '새 모델로 가져오기' },
        { value: 'merge', label: 'DB와 합치기' },
      ]}
      value={mode}
      locked={locked}
      onChoose={(value) => setDdl(value)}
    />
  );
}

type Problem = Parameters<typeof problemText>[0] & {
  severity: 'error' | 'warning';
  line?: number;
  column?: number;
  /** Absent for a DDL text's own problems. */
  file?: string;
  path?: string;
};

function ProblemText({ problem }: { problem: Problem }) {
  const { text, detail } = problemText(problem);
  return (
    <>
      {text}
      {detail !== undefined && <span lang="en"> — {detail}</span>}
    </>
  );
}

/** Errors first, each with its place. */
export function Problems({
  issues,
  goes = false,
}: {
  issues: readonly Problem[];
  /** The places are of the open model: a press closes the dialog and goes there (U-10). */
  goes?: boolean;
}) {
  const model = useApp((state) => state.loaded?.model);
  const setDdl = useApp((state) => state.setDdl);
  const go = useGoToIssue();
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
          <ProblemText problem={issue} />{' '}
          {goes && (
            <Place
              issue={issue}
              model={model}
              onGo={(target) => {
                setDdl(null);
                go(target);
              }}
            />
          )}
          <span className="ddl-place">
            {goes && issue.file !== undefined
              ? ''
              : (issue.file ??
                (issue.line === undefined
                  ? ''
                  : `${issue.line}줄 ${issue.column ?? 1}칸`))}
          </span>
        </li>
      ))}
      {sorted.length > ISSUES_SHOWN && (
        <li>그 밖에 {sorted.length - ISSUES_SHOWN}개</li>
      )}
    </ul>
  );
}

/** The logical name of what the problem is of, as a button that goes there. */
function Place({
  issue,
  model,
  onGo,
}: {
  issue: Problem;
  model: ReadonlyModel | undefined;
  onGo: (target: IssueTarget) => void;
}) {
  if (model === undefined || issue.file === undefined) return null;
  const target = issueTarget(model, {
    file: issue.file,
    path: issue.path ?? '',
  });
  if (target === null) return <span className="ddl-place">{issue.file}</span>;
  return (
    <button
      type="button"
      className="link-button"
      data-testid="ddl-go"
      onClick={() => onGo(target)}
    >
      {targetName(model, target)}
    </button>
  );
}

/** What the DDL does not make and the database must have, or running it fails. */
function Prerequisites({ needs }: { needs: DdlPrerequisites }) {
  const { sql, types } = needs;
  if (sql === '' && types.length === 0) return null;
  return (
    <div className="ddl-needs" data-testid="ddl-prerequisites">
      {sql !== '' && (
        <>
          <p>이 DDL은 스키마를 만들지 않습니다. DB에 없으면 먼저 실행하세요.</p>
          <pre className="mono">{sql}</pre>
        </>
      )}
      {types.length > 0 && (
        <p>DB에 먼저 있어야 하는 사용자 정의 타입: {types.join(', ')}</p>
      )}
    </div>
  );
}

interface Template {
  name: string;
  bytes: Uint8Array;
}

/** The workbook template chosen (F15), kept while the dialog is open whatever the format shown. */
function useTemplate() {
  const [template, setTemplate] = useState<Template | null>(null);
  const [reading, setReading] = useState(false);
  const asked = useRef(0);
  return {
    template,
    reading,
    reset: () => {
      asked.current += 1;
      setReading(false);
      setTemplate(null);
    },
    /** Whether the file was read; `null` when another was chosen meanwhile, which wins. */
    take: async (chosen: File): Promise<boolean | null> => {
      asked.current += 1;
      const mine = asked.current;
      setReading(true);
      try {
        const bytes = new Uint8Array(await chosen.arrayBuffer());
        if (mine !== asked.current) return null;
        setTemplate({ name: chosen.name, bytes });
        return true;
      } catch {
        return mine === asked.current ? false : null;
      } finally {
        if (mine === asked.current) setReading(false);
      }
    },
  };
}

function ExportDialog() {
  const template = useTemplate();
  const model = useApp((state) => state.loaded!.model);
  const shown = useApp((state) => state.names);
  const [format, setFormat] = useState<Format>('ddl');
  const [dialect, setDialect] = useState(() => dialectOf(model));
  const [names, setNames] = useState<'logical' | 'physical'>(shown);
  const picture = format === 'image' || format === 'html';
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
      {picture ? null : format === 'mermaid' ? (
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
  return format === 'image' ? (
    <ImageExport bar={bar} />
  ) : format === 'html' ? (
    <ViewerExport bar={bar} />
  ) : format === 'excel' ? (
    <ExcelExport bar={bar} dialect={dialect} chosen={template} />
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

/** The day here, as `2026-12-26`. */
export function today(): string {
  const now = new Date();
  const two = (part: number) => String(part).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Copying the text of a dialog's text area, and what came of it; `shown` another text says nothing of the one copied. */
export function useCopy(shown?: string) {
  const [result, setResult] = useState<{ of: string; ok: boolean } | null>(
    null,
  );
  const copied =
    result === null || (shown !== undefined && result.of !== shown)
      ? null
      : result.ok
        ? 'yes'
        : 'no';
  const area = useRef<HTMLTextAreaElement>(null);
  return {
    area,
    copy: (text: string) => {
      navigator.clipboard.writeText(text).then(
        () => setResult({ of: text, ok: true }),
        () => {
          // Refused: chosen, so Ctrl+C copies it.
          area.current?.select();
          setResult({ of: text, ok: false });
        },
      );
    },
    status:
      copied === 'yes'
        ? '복사했습니다'
        : copied === 'no'
          ? 'Ctrl+C로 복사하세요'
          : '',
  };
}

function TextExport({
  bar,
  format,
  dialect,
  names,
}: {
  bar: ReactNode;
  format: TextFormat;
  dialect: Dialect;
  names: 'logical' | 'physical';
}) {
  const model = useApp((state) => state.loaded!.model);
  const setDdl = useApp((state) => state.setDdl);
  const { area, copy, status } = useCopy();
  const { text, issues, counts, prerequisites } = useMemo(
    () => exportText(model, format, dialect, names),
    [model, format, dialect, names],
  );
  const label = FORMAT_LABEL[format];
  const empty = text === '';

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
      {!empty && prerequisites !== undefined && (
        <Prerequisites needs={prerequisites} />
      )}
      <Problems issues={issues} goes />
      <div className="dialog-actions">
        <span role="status" className="ddl-status">
          {status}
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
              onClick={() => copy(text)}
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
function ExcelExport({
  bar,
  dialect,
  chosen: { template, reading, reset, take: read },
}: {
  bar: ReactNode;
  dialect: Dialect;
  chosen: ReturnType<typeof useTemplate>;
}) {
  const model = useApp((state) => state.loaded!.model);
  const setDdl = useApp((state) => state.setDdl);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [status, setStatus] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const take = async (chosen: File) => {
    setStatus('');
    const taken = await read(chosen);
    if (taken !== null) setProblems(taken ? [] : ['파일을 읽지 못했습니다.']);
  };
  const save = () => {
    if (reading) return;
    const { bytes, problems, counts } = exportDocs(model, {
      dialect,
      date: today(),
      ...(template === null ? {} : { template: template.bytes }),
    });
    setProblems(
      problems.map(({ sheet, cell, message }) =>
        [sheet, cell, templateText(message)]
          .filter((part) => part !== undefined)
          .join(' · '),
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
              reset();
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
          aria-disabled={reading ? true : undefined}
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

const PICTURES = [
  { value: 'svg', label: 'SVG' },
  { value: 'png', label: 'PNG' },
  { value: 'pdf', label: 'PDF' },
] as const;
type PictureKind = (typeof PICTURES)[number]['value'];

const PICTURE_NOTE: Record<PictureKind, string> = {
  svg: '확대해도 흐려지지 않고 글자를 고르고 찾을 수 있습니다.',
  png: '문서나 메신저에 붙이기 좋은 그림입니다.',
  pdf: '인쇄 창이 열리면 대상에서 "PDF로 저장"을 고르세요. 한 장에 모두 담깁니다.',
};

/** A tab of the canvas as a picture (F16): as the screen shows it, unless chosen otherwise here. */
function ImageExport({ bar }: { bar: ReactNode }) {
  const model = useApp((state) => state.loaded!.model);
  const filter = useApp((state) => state.schemaFilter);
  const activeTab = useApp((state) => state.activeTab);
  const shownNames = useApp((state) => state.names);
  const shownLevel = useApp((state) => state.level);
  const setDdl = useApp((state) => state.setDdl);
  const [kind, setKind] = useState<PictureKind>('svg');
  const [tab, setTab] = useState(activeTab ?? ALL_TAB);
  const [names, setNames] = useState(shownNames);
  const [level, setLevel] = useState(shownLevel);
  const [status, setStatus] = useState('');
  const [making, setMaking] = useState(false);
  /** Counts the choices made: a file of an earlier one says nothing any more. */
  const choices = useRef(0);
  const outside = useApp((state) => state.outside);
  const areas = useMemo(() => areasInTreeOrder(model), [model]);
  const areaName = areas.find((area) => area.id === tab)?.name ?? '전체';
  const title = `${model.manifest?.data.name ?? 'model'} · ${areaName}`;
  const picture = useMemo(
    () =>
      viewSvg(
        buildView(model, { tab, names, level, filter, outside }),
        names,
        title,
        browserMeasure(),
      ),
    [model, tab, names, level, filter, outside, title],
  );
  /** A choice makes what was said of the last file stale. */
  const choose =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      choices.current += 1;
      setStatus('');
    };

  const save = async () => {
    if (picture === undefined || making) return;
    const name = exportFileName(
      model,
      kind,
      undefined,
      tab === ALL_TAB ? undefined : tab,
    );
    if (kind === 'pdf') {
      printPicture(picture, name.replace(/\.pdf$/, ''));
      setStatus('인쇄 창을 열었습니다');
    } else if (kind === 'svg') {
      download(picture.text, 'image/svg+xml', name);
      setStatus('저장했습니다');
    } else {
      const mine = choices.current;
      const say = (text: string) => {
        if (mine === choices.current) setStatus(text);
      };
      setStatus('');
      setMaking(true);
      try {
        download(await pngOf(picture), 'image/png', name);
        say(
          pngScale(picture) < 1
            ? '너무 커서 줄여 저장했습니다. 글자를 읽으려면 SVG가 낫습니다'
            : '저장했습니다',
        );
      } catch {
        say('만들지 못했습니다. SVG로 받아 보세요');
      } finally {
        setMaking(false);
      }
    }
  };

  return (
    <Modal testId="dialog-ddl" wide title={TITLE} onEscape={() => setDdl(null)}>
      {bar}
      <div className="ddl-bar">
        <Segment<PictureKind>
          label="파일"
          prefix="image-kind"
          choices={PICTURES}
          value={kind}
          onChoose={choose(setKind)}
        />
        <Segment<'logical' | 'physical'>
          label="이름"
          prefix="image-names"
          choices={[
            { value: 'logical', label: '논리명' },
            { value: 'physical', label: '물리명' },
          ]}
          value={names}
          onChoose={choose(setNames)}
        />
        <Segment<Level>
          label="표시 수준"
          prefix="image-level"
          choices={[
            { value: 'entity', label: '엔터티' },
            { value: 'key', label: '키' },
            { value: 'attribute', label: '속성' },
          ]}
          value={level}
          onChoose={choose(setLevel)}
        />
      </div>
      <label className="ddl-name">
        <span className="field-label">주제영역</span>
        <select
          className="input"
          data-testid="image-tab"
          value={tab}
          onChange={(event) => choose(setTab)(event.target.value)}
        >
          <option value={ALL_TAB}>전체</option>
          {areas.map((area) => (
            <option key={area.id} value={area.id}>
              {area.name}
            </option>
          ))}
        </select>
      </label>
      {picture === undefined ? (
        <p className="dialog-text" data-testid="image-empty">
          그릴 엔터티가 없습니다. 주제영역이나 이름을 바꿔 보세요.
        </p>
      ) : (
        <p className="dialog-note" data-testid="image-size">
          {picture.width} × {picture.height} · {PICTURE_NOTE[kind]}
          {filter !== undefined && ' 왼쪽의 스키마 필터를 따릅니다.'}
        </p>
      )}
      <div className="dialog-actions">
        <span role="status" className="ddl-status">
          {making ? '만드는 중' : status}
        </span>
        {picture !== undefined && (
          <button
            type="button"
            className="button primary"
            data-testid="ddl-download"
            aria-disabled={making ? true : undefined}
            onClick={() => void save()}
          >
            {kind === 'pdf' ? 'PDF로 인쇄' : `${kind.toUpperCase()}로 받기`}
          </button>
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

/** The model as one page that opens anywhere (F16). */
function ViewerExport({ bar }: { bar: ReactNode }) {
  const model = useApp((state) => state.loaded!.model);
  const setDdl = useApp((state) => state.setDdl);
  const [status, setStatus] = useState('');
  const save = async () => {
    setStatus('만드는 중');
    try {
      const response = await fetch(`./${VIEWER_FILE}`);
      if (!response.ok) throw new Error(String(response.status));
      download(
        viewerPage(model, await response.text()),
        'text/html',
        exportFileName(model, 'html'),
      );
      setStatus('저장했습니다');
    } catch {
      setStatus('뷰어를 읽지 못했습니다. 새로고침한 뒤 다시 해 보세요');
    }
  };
  return (
    <Modal testId="dialog-ddl" wide title={TITLE} onEscape={() => setDdl(null)}>
      {bar}
      <p className="dialog-text">
        모델 전체를 볼 수 있는 HTML 파일 하나를 만듭니다. 받은 사람은 설치 없이
        아무 브라우저에서 열어 검색하고, 주제영역과 논리명·물리명을 바꿔 볼 수
        있습니다. 고칠 수는 없습니다.
      </p>
      <p className="dialog-note" data-testid="viewer-note">
        파일을 가진 사람은 모든 엔터티와 속성, 정의를 볼 수 있습니다. 메모와
        단어사전은 넣지 않습니다.
      </p>
      <div className="dialog-actions">
        <span role="status" className="ddl-status">
          {status}
        </span>
        <button
          type="button"
          className="button primary"
          data-testid="ddl-download"
          aria-disabled={status === '만드는 중' ? true : undefined}
          onClick={() => {
            if (status !== '만드는 중') void save();
          }}
        >
          HTML로 받기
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

/** A DDL or DBML given as a text or a file, and what it is taken for. */
export function useSource(
  start: Dialect,
  /** Anything given anew makes what was read stale. */
  again: () => void,
  onFile?: (name: string) => void,
) {
  const [text, setText] = useState('');
  const [format, setFormat] = useState<'ddl' | 'dbml'>('ddl');
  const [dialect, setDialect] = useState<Dialect>(start);
  const [problem, setProblem] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  /** Counts the files chosen: only the last one is taken. */
  const asked = useRef(0);
  const anew = () => {
    setProblem(null);
    again();
  };
  const take = async (chosen: File) => {
    anew();
    asked.current += 1;
    const mine = asked.current;
    setReading(true);
    try {
      const bytes = await chosen.arrayBuffer();
      if (mine !== asked.current) return;
      const given = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      anew();
      setText(given);
      const dbml = /\.dbml$/i.test(chosen.name) || isDbml(given);
      setFormat(dbml ? 'dbml' : 'ddl');
      setDialect(dbml ? dbmlDialect(given) : guessDialect(given));
      onFile?.(chosen.name);
    } catch (error) {
      if (mine !== asked.current) return;
      setProblem(
        error instanceof TypeError
          ? 'UTF-8 글이 아닙니다. UTF-8로 저장한 뒤 다시 고르세요.'
          : '파일을 읽지 못했습니다.',
      );
    } finally {
      if (mine === asked.current) setReading(false);
    }
  };
  return {
    text,
    format,
    dialect,
    problem,
    reading,
    setProblem,
    take,
    setText: (value: string) => {
      setText(value);
      anew();
    },
    setFormat: (value: 'ddl' | 'dbml') => {
      setFormat(value);
      anew();
    },
    setDialect: (value: Dialect) => {
      setDialect(value);
      anew();
    },
  };
}
type Source = ReturnType<typeof useSource>;

/** The bar and the text of a source. */
export function SourceInput({
  source,
  busy,
  label,
}: {
  source: Source;
  busy: boolean;
  label: string;
}) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="ddl-bar">
        <Mode locked={busy} />
        <Segment<'ddl' | 'dbml'>
          label="형식"
          prefix="ddl-format"
          choices={TEXT_FORMATS}
          value={source.format}
          onChoose={source.setFormat}
        />
        <Segment
          label="DBMS"
          prefix="ddl-dialect"
          choices={DIALECTS}
          value={source.dialect}
          onChoose={source.setDialect}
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
            if (chosen !== undefined) void source.take(chosen);
          }}
        />
      </div>
      <textarea
        className="input ddl-text"
        data-testid="ddl-input"
        aria-label={`${label} ${FORMAT_LABEL[source.format]}`}
        placeholder={source.format === 'ddl' ? 'CREATE TABLE …' : 'Table … {'}
        spellCheck={false}
        readOnly={source.reading || busy}
        value={source.text}
        onChange={(event) => source.setText(event.target.value)}
      />
    </>
  );
}

function ImportDialog() {
  const setDdl = useApp((state) => state.setDdl);
  const createModel = useApp((state) => state.createModel);
  const [name, setName] = useState('');
  const [read, setRead] = useState<ReadText | null>(null);
  const [writing, setWriting] = useState(false);
  const source = useSource(
    'postgresql',
    () => setRead(null),
    (chosen) => setName((now) => now || chosen.replace(/\.[^.]*$/, '')),
  );
  const { text, format, dialect, problem, reading, setProblem } = source;
  const again = () => {
    setRead(null);
    setProblem(null);
  };

  const create = async () => {
    if (read?.model === undefined || writing || reading) return;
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
      <SourceInput source={source} busy={writing} label="가져올" />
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
            disabled={reading || text.trim() === ''}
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
            aria-disabled={writing || reading ? true : undefined}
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
