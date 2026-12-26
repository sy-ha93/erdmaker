import type { DiffItem, DiffPart } from '@erdmaker/core';
import { useEffect, useState } from 'react';
import type { ChangesetFile } from '../../state/store';
import {
  CHANGE_MARK,
  CHANGE_TEXT,
  comparisonFor,
  comparisonOf,
  DIFF_KIND_LABEL,
  evaluateChangeset,
  fieldText,
  summaryText,
} from '../../view/compare';
import { refusalText } from '../../view/refusal-text';
import { STOPPED_LABEL } from '../../view/stopped-merge';
import { UNTITLED } from './untitled';
import { focusNext } from '../right/focus-next';
import { useApp } from '../store-context';

/** The most changes drawn at once. */
const ITEM_LIMIT = 300;

/** The left panel's changes tab (F14): the version to compare with, what differs, the changesets. */
export function ChangesPane() {
  const model = useApp((state) => state.loaded?.model);
  if (model === undefined) return null;
  return (
    <div className="changes-pane" data-testid="changes-pane">
      <Stopped />
      <Versions />
      <Changes />
      <Changesets />
    </div>
  );
}

/** The merge Git is stopped in, for as long as it is. */
function Stopped() {
  const stopped = useApp((state) => state.stoppedMerge);
  const setMerging = useApp((state) => state.setMerging);
  if (stopped === null) return null;
  return (
    <section data-testid="stopped-merge">
      <h3 className="panel-section-title">
        멈춘 {STOPPED_LABEL[stopped.kind]}
      </h3>
      <p className="changeset-text">
        Git이 {STOPPED_LABEL[stopped.kind]} 도중에 멈춰 커밋을 기다립니다.
      </p>
      <div className="form-actions">
        <button
          type="button"
          className="button"
          data-testid="stopped-merge-open"
          onClick={() => setMerging(true)}
        >
          모델 합치기
        </button>
      </div>
    </section>
  );
}

const GROUPS = [
  { kind: 'branch', label: '브랜치' },
  { kind: 'remote', label: '원격 브랜치' },
  { kind: 'tag', label: '태그' },
] as const;

function Versions() {
  const versions = useApp((state) => state.versions);
  const read = useApp((state) => state.readVersions);
  const compareWith = useApp((state) => state.compareWith);
  const comparing = useApp((state) => state.comparing);
  const error = useApp((state) => state.compareError);
  const [chosen, setChosen] = useState<string | null>(null);
  // Each time the tab opens: branches come and go outside.
  useEffect(() => void read(), [read]);
  const heading = <h3 className="panel-section-title">기준 버전과 비교</h3>;
  const problem = error !== null && (
    <p className="changes-error" role="alert" data-testid="compare-error">
      {error}
    </p>
  );
  if (versions === null) {
    return (
      <section>
        {heading}
        <p className="panel-empty">Git 저장소를 읽는 중…</p>
      </section>
    );
  }
  if (versions === 'none' || versions.versions.length === 0) {
    return (
      <section>
        {heading}
        {problem}
        <p className="panel-empty" data-testid="no-versions">
          {versions === 'none'
            ? '연 폴더에 Git 저장소(.git)가 없습니다. 비교하려면 저장소의 맨 위 폴더를 여세요.'
            : '이 저장소에는 아직 커밋이 없습니다.'}
        </p>
      </section>
    );
  }
  const list = versions.versions;
  const value =
    list.find(({ ref }) => ref === chosen) ??
    list.find(({ kind, name }) => kind === 'branch' && name === 'main') ??
    list.find(({ kind, name }) => kind === 'branch' && name === 'master') ??
    list[0];
  return (
    <section>
      {heading}
      <p className="changes-branch">
        지금 브랜치{' '}
        <span className="branch-name" data-testid="branch-name">
          {versions.branch ?? '없음(특정 커밋)'}
        </span>
      </p>
      <div className="search-box">
        <select
          className="search-input"
          data-testid="version-select"
          aria-label="기준 버전"
          value={value.ref}
          onChange={(event) => setChosen(event.target.value)}
        >
          {list
            .filter(({ kind }) => kind === 'head')
            .map(({ ref }) => (
              <option key={ref} value={ref}>
                마지막 커밋 (HEAD)
              </option>
            ))}
          {GROUPS.map(({ kind, label }) => {
            const own = list.filter((version) => version.kind === kind);
            return own.length === 0 ? null : (
              <optgroup key={kind} label={label}>
                {own.map(({ ref, name }) => (
                  <option key={ref} value={ref}>
                    {name}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
        <button
          type="button"
          className="button"
          data-testid="compare-start"
          aria-disabled={comparing ? true : undefined}
          onClick={() => {
            if (!comparing) void compareWith(value.ref, value.name);
          }}
        >
          {comparing ? '읽는 중' : '비교'}
        </button>
      </div>
      {problem}
    </section>
  );
}

/** What differs in the comparison on screen; a press goes to it on the canvas. */
function Changes() {
  const comparison = useApp(comparisonOf);
  if (comparison === null) return null;
  const { items } = comparison.diff;
  return (
    <section>
      <h3 className="panel-section-title">바뀐 것 {items.length}</h3>
      {items.length === 0 && (
        <p className="panel-empty" data-testid="no-changes">
          다른 것이 없습니다
        </p>
      )}
      <ul className="change-list" data-testid="change-list">
        {items.slice(0, ITEM_LIMIT).map((item) => (
          <Change key={`${item.kind}/${item.id}`} item={item} />
        ))}
      </ul>
      {items.length > ITEM_LIMIT && (
        <p className="search-more">외 {items.length - ITEM_LIMIT}건</p>
      )}
    </section>
  );
}

function Change({ item }: { item: DiffItem }) {
  const revealEntity = useApp((state) => state.revealEntity);
  const revealRelationship = useApp((state) => state.revealRelationship);
  const { kind, id, name, change, fields, attributes, keys } = item;
  const go =
    kind === 'entity'
      ? () => revealEntity(id)
      : kind === 'relationship'
        ? () => revealRelationship(id)
        : undefined;
  const testId = `change-${kind}-${id}`;
  const text = (
    <>
      <span className="change-sign">{CHANGE_MARK[change]}</span>
      <span className="change-name">{name === '' ? id : name}</span>
      <span className="change-kind">
        {DIFF_KIND_LABEL[kind]} {CHANGE_TEXT[change]}
      </span>
    </>
  );
  const parts = change === 'modified' ? { attributes, keys } : null;
  return (
    <li>
      {go === undefined ? (
        <div className={`change-row ${change}`} data-testid={testId}>
          {text}
        </div>
      ) : (
        <button
          type="button"
          className={`change-row ${change}`}
          data-testid={testId}
          onClick={go}
        >
          {text}
        </button>
      )}
      {(fields.length > 0 || parts !== null) && (
        <ul className="change-details">
          {fields.map((field) => (
            <li key={field.field}>{fieldText(field)}</li>
          ))}
          {parts?.attributes.map((part) => (
            <Part key={`a/${part.id}`} label="속성" part={part} />
          ))}
          {parts?.keys.map((part) => (
            <Part key={`k/${part.id}`} label="키" part={part} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Part({ label, part }: { label: string; part: DiffPart }) {
  return (
    <li>
      <span className={`change-part ${part.change}`}>
        <span className="change-sign">{CHANGE_MARK[part.change]}</span> {label}{' '}
        <span className="change-name">
          {part.name === '' ? part.id : part.name}
        </span>
      </span>
      {part.fields.length > 0 && (
        <ul className="change-details">
          {part.fields.map((field) => (
            <li key={field.field}>{fieldText(field)}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Changesets() {
  const changesets = useApp((state) => state.changesets);
  return (
    <section>
      <h3 className="panel-section-title">
        기다리는 변경안 {changesets.length}
      </h3>
      {changesets.length === 0 ? (
        <p className="panel-empty" data-testid="no-changesets">
          없습니다. MCP로 연결한 AI가 모델을 고치면 여기에 나타납니다.
        </p>
      ) : (
        <ul className="changeset-list">
          {changesets.map((file) => (
            <ChangesetCard key={file.id} file={file} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ChangesetCard({ file: { id, text } }: { file: ChangesetFile }) {
  const model = useApp((state) => state.loaded!.model);
  const shown = useApp(
    ({ compare }) => compare?.kind === 'changeset' && compare.id === id,
  );
  const canWrite = useApp(
    ({ edit, dialog }) =>
      dialog === null &&
      (edit.permission === 'granted' || edit.permission === 'prompt'),
  );
  const preview = useApp((state) => state.previewChangeset);
  const end = useApp((state) => state.endCompare);
  const accept = useApp((state) => state.acceptChangeset);
  const reject = useApp((state) => state.rejectChangeset);
  const [working, setWorking] = useState(false);
  const takenFiles = useApp((state) => state.takenFiles);
  // The text the person was asked about: one added to since is asked anew.
  const [asked, setAsked] = useState<string | null>(null);
  const asking = asked === text;
  const run = evaluateChangeset(model, id, text, takenFiles);
  const { changeset } = run;
  const locked = working || !canWrite;
  const revealEntity = useApp((state) => state.revealEntity);
  const revealRelationship = useApp((state) => state.revealRelationship);
  const openTab = useApp((state) => state.openTab);
  /** To the first thing it changes: the tab shown may hold none of it (U-16). */
  const goToFirst = () => {
    if (!run.ok) return;
    const { items } = comparisonFor(model, run.after, model).diff;
    const entity = items.find(({ kind }) => kind === 'entity');
    const link = items.find(({ kind }) => kind === 'relationship');
    if (entity !== undefined) revealEntity(entity.id);
    else if (link !== undefined) revealRelationship(link.id);
    else {
      const area = items.find(
        ({ kind, id }) =>
          kind === 'subject-area' &&
          model.subjectAreas.some(({ data }) => data.id === id),
      );
      if (area !== undefined) openTab(area.id);
    }
  };
  const work = (action: () => Promise<void>) => {
    if (locked) return;
    setWorking(true);
    void action().finally(() => {
      setWorking(false);
      setAsked(null);
      focusNext('left-tab-changes');
    });
  };
  return (
    <li className="changeset" data-testid={`changeset-${id}`}>
      <p className="changeset-title" title={id}>
        {changeset?.title ?? UNTITLED}
      </p>
      {changeset?.description !== undefined && (
        <p className="changeset-text">{changeset.description}</p>
      )}
      {changeset !== undefined && (
        <p className="changeset-meta">
          {new Date(changeset.updatedAt ?? changeset.createdAt).toLocaleString(
            'ko-KR',
          )}
          {changeset.author?.client !== undefined &&
            ` · ${changeset.author.client}`}
        </p>
      )}
      {run.ok ? (
        <p className="changeset-text" data-testid={`changeset-${id}-summary`}>
          {summaryText(comparisonFor(model, run.after, model).diff)}
        </p>
      ) : (
        <p className="changes-error" data-testid={`changeset-${id}-stale`}>
          지금 모델에 맞지 않아 받을 수 없습니다: {refusalText(run.message)}
        </p>
      )}
      <div className="form-actions">
        {asking ? (
          <>
            <span className="changeset-text">이 변경안을 지울까요?</span>
            <button
              type="button"
              className="button danger-text"
              data-testid={`changeset-${id}-reject-yes`}
              aria-disabled={locked ? true : undefined}
              onClick={() => work(() => reject(id, text))}
            >
              지우기
            </button>
            <button
              type="button"
              className="button"
              data-testid={`changeset-${id}-reject-no`}
              onClick={() => {
                setAsked(null);
                focusNext(`changeset-${id}-reject`);
              }}
            >
              취소
            </button>
          </>
        ) : (
          <>
            {run.ok && (
              <>
                <button
                  type="button"
                  className="button primary"
                  data-testid={`changeset-${id}-accept`}
                  aria-disabled={locked ? true : undefined}
                  onClick={() => work(() => accept(id, text))}
                >
                  받기
                </button>
                <button
                  type="button"
                  className="button"
                  data-testid={`changeset-${id}-preview`}
                  aria-pressed={shown}
                  onClick={() => {
                    if (shown) return end();
                    preview(id);
                    goToFirst();
                  }}
                >
                  {shown ? '그만 보기' : '미리 보기'}
                </button>
              </>
            )}
            <button
              type="button"
              className="button"
              data-testid={`changeset-${id}-reject`}
              aria-disabled={locked ? true : undefined}
              onClick={() => {
                if (locked) return;
                setAsked(text);
                focusNext(`changeset-${id}-reject-yes`);
              }}
            >
              거절
            </button>
          </>
        )}
      </div>
    </li>
  );
}
