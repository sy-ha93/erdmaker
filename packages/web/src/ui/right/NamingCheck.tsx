import type { NamingViolation, ReadonlyModel } from '@erdmaker/core';
import { droppedBy } from '../../view/edit-commands';
import {
  fixesOf,
  namingReport,
  violationText,
  type Fix,
} from '../../view/naming';
import { ISSUE_LIMIT } from '../../view/panel';
import { useApp } from '../store-context';
import { canEdit } from './editable';

/** What the violation is about: `고객.고객번호`, or the term. */
function placeOf(model: ReadonlyModel, violation: NamingViolation): string {
  const entity = model.entities.find(
    ({ data }) => data.id === violation.entity,
  )?.data;
  const attribute = entity?.attributes.find(
    ({ id }) => id === violation.attribute,
  );
  return entity === undefined
    ? `용어 ${violation.term ?? ''}`
    : `${entity.name}.${attribute?.name ?? ''}`;
}

/** The buttons that put a violation right at once. */
function Fixes({ fixes, testId }: { fixes: Fix[]; testId: string }) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const openDictionary = useApp((state) => state.openDictionary);
  const model = useApp((state) => state.loaded?.model);
  const tell = useApp((state) => state.tell);
  if (fixes.length === 0) return null;
  return (
    <span className="naming-fixes">
      {fixes.map((fix, n) => (
        <button
          key={n}
          type="button"
          className="button small"
          data-testid={`${testId}-fix-${n}`}
          aria-disabled={editable ? undefined : true}
          onClick={() => {
            if (!editable) return;
            if (fix.kind === 'word') {
              openDictionary('word', { create: fix.name });
            } else {
              // Within the event: a write permission to ask leaves first (FR-05).
              const notice = model && droppedBy(model, fix.command);
              void execute(fix.command).then((result) => {
                if (result.ok && notice !== undefined) tell(notice);
              });
            }
          }}
        >
          {fix.kind === 'word' ? `단어 추가: ${fix.name}` : fix.label}
        </button>
      ))}
    </span>
  );
}

/**
 * The check of the names against the dictionary, under the issues (F13): the
 * rate, then each violation with what puts it right. It stops no save.
 */
export function NamingCheck() {
  const model = useApp((state) => state.loaded?.model);
  const revealEntity = useApp((state) => state.revealEntity);
  const openDictionary = useApp((state) => state.openDictionary);
  if (model === undefined) return null;
  const report = namingReport(model);
  if (report === null) {
    return (
      <section className="naming-check" data-testid="naming-check">
        <h3 className="form-title">단어사전 준수</h3>
        <p className="panel-empty" data-testid="naming-none">
          단어사전이 비어 있어 검사하지 않았습니다
        </p>
      </section>
    );
  }
  const shown = report.violations.slice(0, ISSUE_LIMIT);
  return (
    <section className="naming-check" data-testid="naming-check">
      <h3 className="form-title">단어사전 준수</h3>
      <p className="naming-rate" data-testid="naming-rate">
        {report.rate === null
          ? '검사할 속성 없음'
          : `준수율 ${report.rate.toFixed(1)}% · 속성 ${report.checked}개 중 ${report.compliant}개`}
        {report.unassessable > 0 && ` · 판정 못 함 ${report.unassessable}개`}
      </p>
      <ul className="issue-list" data-testid="naming-list">
        {shown.map((violation, n) => {
          const { entity, attribute, term } = violation;
          return (
            <li
              key={n}
              className="issue-row goes"
              data-testid={`naming-row-${n}`}
            >
              <button
                type="button"
                className="issue-go"
                data-testid={`naming-row-${n}-go`}
                onClick={() => {
                  if (entity !== undefined) revealEntity(entity, { attribute });
                  else if (term !== undefined) {
                    openDictionary('term', { id: term });
                  }
                }}
              >
                <span className="naming-place">
                  {placeOf(model, violation)}
                </span>
                <span>{violationText(model, violation)}</span>
              </button>
              <Fixes
                fixes={fixesOf(model, violation)}
                testId={`naming-row-${n}`}
              />
            </li>
          );
        })}
      </ul>
      {report.violations.length > shown.length && (
        <p className="panel-more">
          외 {report.violations.length - shown.length}건
        </p>
      )}
    </section>
  );
}

/** The chosen attribute's own violations in its form. */
export function AttrNaming({
  model,
  entity,
  attribute,
}: {
  model: ReadonlyModel;
  entity: string;
  attribute: string;
}) {
  const own = (namingReport(model)?.violations ?? []).filter(
    (violation) =>
      violation.entity === entity && violation.attribute === attribute,
  );
  if (own.length === 0) return null;
  return (
    <div className="attr-naming" data-testid="attr-naming">
      {own.map((violation, n) => (
        <div key={n} className="attr-naming-row">
          <span>{violationText(model, violation)}</span>
          <Fixes
            fixes={fixesOf(model, violation)}
            testId={`attr-naming-${n}`}
          />
        </div>
      ))}
    </div>
  );
}
