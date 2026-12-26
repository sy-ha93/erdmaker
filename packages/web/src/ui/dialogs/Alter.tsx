import { ddlAlter, type ReadonlyModel } from '@erdmaker/core';
import { useMemo, useState } from 'react';
import { alterWarningText } from '../../view/alter';
import { dialectOf, type Dialect } from '../../view/ddl';
import { problemText } from '../../view/issue-text';
import { Segment } from '../Segment';
import { DIALECTS, download, useCopy } from './Ddl';
import { Modal } from './Modal';

/** The most warnings and errors listed; the rest are counted. */
const SHOWN = 100;

/** The `ALTER` draft from `before` to `after` (`docs/specs/ddl-alter.md` FR-06). */
export function AlterDialog({
  before,
  after,
  onClose,
}: {
  before: ReadonlyModel;
  after: ReadonlyModel;
  onClose: () => void;
}) {
  const [dialect, setDialect] = useState<Dialect>(() => dialectOf(after));
  return (
    <Modal testId="dialog-alter" wide title="ALTER 초안" onEscape={onClose}>
      <div className="ddl-bar">
        <Segment<Dialect>
          label="DBMS"
          prefix="alter-dialect"
          choices={DIALECTS}
          value={dialect}
          onChoose={setDialect}
        />
      </div>
      <Draft
        key={dialect}
        before={before}
        after={after}
        dialect={dialect}
        onClose={onClose}
      />
    </Modal>
  );
}

function Draft({
  before,
  after,
  dialect,
  onClose,
}: {
  before: ReadonlyModel;
  after: ReadonlyModel;
  dialect: Dialect;
  onClose: () => void;
}) {
  const { text, statements, commented, warnings, issues } = useMemo(
    () => ddlAlter(before, after, dialect),
    [before, after, dialect],
  );
  const { area, copy, status } = useCopy(text);
  const problems = [
    ...issues.before.map((issue) => ({ side: '전', issue })),
    ...issues.after.map((issue) => ({ side: '후', issue })),
  ];
  const errors = problems.filter(({ issue }) => issue.severity === 'error');
  const said = ({ side, issue }: (typeof problems)[number]) => {
    const { text: line, detail } = problemText(issue);
    return `${side}: ${line}${detail === undefined ? '' : ` — ${detail}`}`;
  };
  const lines = [
    ...errors.map(said),
    // What the DBMS does otherwise than the DDL reads, of the later version.
    ...issues.after
      .filter(({ severity }) => severity === 'warning')
      .map((issue) => said({ side: '후', issue })),
    ...warnings.map(alterWarningText),
  ];
  const empty = text === '' || statements + commented === 0;
  return (
    <>
      {text === '' ? (
        <p className="dialog-text" data-testid="alter-refused">
          DDL을 만들 수 없는 버전이 있어 초안을 만들지 못했습니다.
        </p>
      ) : empty ? (
        <p className="dialog-text" data-testid="alter-none">
          DB에서 바꿀 것이 없습니다.
        </p>
      ) : (
        <>
          <p className="dialog-note">
            실행하지 않습니다. 내용을 확인하고 DB의 사본에서 먼저 돌려 보세요.
            뷰, 트리거, CHECK와 데이터는 모릅니다.
          </p>
          <textarea
            ref={area}
            className="input ddl-text"
            data-testid="alter-text"
            aria-label="ALTER 초안"
            readOnly
            value={text}
          />
          <p className="dialog-note" data-testid="alter-counts">
            실행할 문장 {statements} · 주석으로 둔 DROP {commented}
          </p>
        </>
      )}
      {lines.length > 0 && (
        <ul className="ddl-issues" data-testid="alter-warnings" tabIndex={0}>
          {lines.slice(0, SHOWN).map((line, at) => (
            <li key={at}>
              <span
                className={at < errors.length ? 'ddl-error' : 'ddl-warning'}
              >
                {at < errors.length ? '오류' : '주의'}
              </span>{' '}
              {line}
            </li>
          ))}
          {lines.length > SHOWN && <li>그 밖에 {lines.length - SHOWN}개</li>}
        </ul>
      )}
      <div className="dialog-actions">
        <span role="status" className="ddl-status">
          {status}
        </span>
        {!empty && (
          <>
            <button
              type="button"
              className="button primary"
              data-testid="alter-download"
              onClick={() =>
                download(
                  text,
                  'application/sql',
                  `${after.manifest?.data.id ?? 'model'}.alter.${dialect}.sql`,
                )
              }
            >
              파일로 받기
            </button>
            <button
              type="button"
              className="button"
              data-testid="alter-copy"
              onClick={() => copy(text)}
            >
              복사
            </button>
          </>
        )}
        <button
          type="button"
          className="button"
          data-testid="alter-close"
          onClick={onClose}
        >
          닫기
        </button>
      </div>
    </>
  );
}
