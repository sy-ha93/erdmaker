import {
  ddlMergeCommand,
  type MergeRename,
  planDdlMerge,
} from '@erdmaker/core';
import { useMemo, useState } from 'react';
import { ALL_TAB } from '../../state/tabs';
import { CHANGE_MARK, CHANGE_TEXT } from '../../view/compare';
import { dialectOf, readText, type ReadText } from '../../view/ddl';
import {
  byTable,
  chosenItems,
  MERGE_KIND,
  mergeCaution,
  mergeFieldText,
  mergeNoteText,
  pressed,
  type Said,
} from '../../view/merge';
import { Check } from '../right/Check';
import { canEdit } from '../right/editable';
import { useApp } from '../store-context';
import { Problems, SourceInput, TITLE, useSource } from './Ddl';
import { Modal } from './Modal';

const renameKey = ({ entity, attribute, to }: MergeRename) =>
  JSON.stringify([entity, attribute ?? null, to]);

/** Takes what a changed database has into the open model (`docs/specs/ddl-merge.md`). */
export function MergeDialog() {
  const model = useApp((state) => state.loaded!.model);
  const editable = useApp(canEdit);
  const activeTab = useApp((state) => state.activeTab);
  const area = model.subjectAreas.find(({ data }) => data.id === activeTab)
    ?.data.name;
  const setDdl = useApp((state) => state.setDdl);
  const execute = useApp((state) => state.execute);
  const [read, setRead] = useState<ReadText | null>(null);
  const [renames, setRenames] = useState<
    readonly (MergeRename & { table: string; from: string })[]
  >([]);
  const [said, setSaid] = useState<Said>(new Map());
  const [busy, setBusy] = useState(false);
  const source = useSource(dialectOf(model), () => setRead(null));

  const next = read?.model;
  const plan = useMemo(
    () =>
      next === undefined
        ? null
        : planDdlMerge(model, next, source.dialect, { renames }),
    [model, next, source.dialect, renames],
  );
  const chosen = useMemo(
    () => (plan === null ? new Set<string>() : chosenItems(plan, said)),
    [plan, said],
  );
  const groups = useMemo(() => (plan === null ? [] : byTable(plan)), [plan]);

  const order = useMemo(
    () => new Map(plan?.items.map((item, at) => [item, at])),
    [plan],
  );

  const compare = () => {
    source.setProblem(null);
    setRenames([]);
    setSaid(new Map());
    setRead(readText(source.text, source.format, source.dialect, ''));
  };
  const apply = async () => {
    if (next === undefined || chosen.size === 0 || busy || !editable) return;
    setBusy(true);
    const command = ddlMergeCommand(model, next, source.dialect, {
      renames,
      chosen,
      ...(activeTab === null || activeTab === ALL_TAB
        ? {}
        : { subjectArea: activeTab }),
    });
    const result = await execute(command);
    setBusy(false);
    // Refused: the toast says why, and the choices stay.
    if (result.ok) setDdl(null);
  };
  const close = () => {
    if (!busy) setDdl(null);
  };
  const says = (take: (suggested: boolean) => boolean) =>
    setSaid(new Map(plan!.items.map((one) => [one.id, take(one.suggested)])));
  const candidates = [
    ...renames,
    ...(plan?.candidates ?? []).filter(
      (one) => !renames.some((other) => renameKey(other) === renameKey(one)),
    ),
  ];

  return (
    <Modal testId="dialog-ddl" wide title={TITLE} onEscape={close}>
      {plan === null ? (
        <>
          <p className="dialog-text">
            지금 DB에서 뽑은 DDL을 열어 둔 모델과 비교해, 고른 것만 모델에
            옮깁니다. 논리명, 정의, 주제영역은 그대로 둡니다.
          </p>
          <SourceInput source={source} busy={busy} label="합칠" />
        </>
      ) : (
        <>
          <p className="dialog-text" data-testid="merge-counts" role="status">
            {plan.items.length === 0
              ? '모델과 DDL의 물리 구조가 같습니다.'
              : `다른 것 ${plan.items.length} · 고른 것 ${chosen.size}`}
            {read!.skipped > 0 && ` · 읽지 못한 문장 ${read!.skipped}`}
          </p>
          {plan.items.some(({ suggested }) => !suggested) && (
            <p className="dialog-note">
              DDL에 없는 테이블과 외래 키는 고르지 않은 채로 둡니다. 일부만 뽑은
              DDL이거나, DB에 외래 키를 두지 않았을 수 있기 때문입니다.
            </p>
          )}
          {area !== undefined &&
            plan.items.some(
              ({ kind, change }) => kind === 'entity' && change === 'added',
            ) && (
              <p className="dialog-note">
                새 테이블은 지금 탭의 주제영역에 들어갑니다: {area}
              </p>
            )}
          {candidates.length > 0 && (
            <fieldset className="merge-renames" data-testid="merge-renames">
              <legend className="field-label">
                이름이 바뀐 것이면 고르세요. 아니면 삭제와 추가로 봅니다.
              </legend>
              {candidates.map((one, k) => (
                <label key={renameKey(one)} className="merge-row">
                  <Check
                    data-testid={`merge-rename-${k}`}
                    checked={k < renames.length}
                    aria-label={`${one.from}에서 ${one.to}로 이름이 바뀜`}
                    locked={false}
                    onToggle={(take) =>
                      setRenames((now) =>
                        take
                          ? [...now, one]
                          : now.filter(
                              (other) => renameKey(other) !== renameKey(one),
                            ),
                      )
                    }
                  />
                  <span className="change-name">
                    {one.attribute === undefined
                      ? `테이블 ${one.from} → ${one.to}`
                      : `${one.table}.${one.from} → ${one.to}`}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {plan.notes.length > 0 && (
            <ul className="ddl-issues" data-testid="merge-notes" tabIndex={0}>
              {plan.notes.map((note) => (
                <li key={`${note.table}.${note.name}`}>
                  <span className="ddl-warning">주의</span>{' '}
                  {mergeNoteText(note)}
                </li>
              ))}
            </ul>
          )}
          {groups.length > 0 && (
            <>
              <div className="ddl-bar">
                <button
                  type="button"
                  className="button small"
                  data-testid="merge-suggested"
                  onClick={() => setSaid(new Map())}
                >
                  처음대로
                </button>
                <button
                  type="button"
                  className="button small"
                  data-testid="merge-all"
                  onClick={() => says(() => true)}
                >
                  모두 고르기
                </button>
                <button
                  type="button"
                  className="button small"
                  data-testid="merge-none"
                  onClick={() => says(() => false)}
                >
                  모두 빼기
                </button>
              </div>
              <ul
                className="merge-list"
                data-testid="merge-list"
                tabIndex={0}
                aria-label="모델과 DDL의 다른 것"
              >
                {groups.map(({ table, items }) => (
                  <li key={table} className="merge-table">
                    <h3>{table}</h3>
                    {items.map((item) => (
                      <label key={item.id} className="merge-row">
                        <Check
                          data-testid={`merge-item-${order.get(item)}`}
                          checked={chosen.has(item.id)}
                          aria-label={`${table}의 ${MERGE_KIND[item.kind]} ${item.name} ${CHANGE_TEXT[item.change]}`}
                          locked={false}
                          onToggle={(take) =>
                            setSaid((now) => pressed(plan, now, item.id, take))
                          }
                        />
                        <span className={`change-part ${item.change}`}>
                          <span aria-hidden="true" className="change-sign">
                            {CHANGE_MARK[item.change]}
                          </span>{' '}
                          {MERGE_KIND[item.kind]}{' '}
                          <span className="change-name">{item.name}</span>
                        </span>
                        <span className="merge-fields">
                          {item.fields
                            .map((field) => mergeFieldText(item, field))
                            .join(' · ')}
                          {mergeCaution(item).map((text) => (
                            <span key={text} className="merge-caution">
                              {text}
                            </span>
                          ))}
                        </span>
                      </label>
                    ))}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {read !== null && next === undefined && (
        <p className="dialog-text" role="status">
          비교할 수 없습니다.
        </p>
      )}
      {read !== null && <Problems issues={read.issues} />}
      {source.problem !== null && (
        <p className="field-error" role="alert" data-testid="ddl-problem">
          {source.problem}
        </p>
      )}
      <div className="dialog-actions">
        {plan === null ? (
          <button
            type="button"
            className="button primary"
            data-testid="merge-compare"
            disabled={source.reading || source.text.trim() === ''}
            onClick={compare}
          >
            비교하기
          </button>
        ) : (
          <>
            <button
              type="button"
              className="button"
              data-testid="merge-back"
              aria-disabled={busy ? true : undefined}
              onClick={() => {
                if (!busy) setRead(null);
              }}
            >
              DDL 바꾸기
            </button>
            {plan.items.length > 0 && (
              <button
                type="button"
                className="button primary"
                data-testid="merge-apply"
                disabled={!editable || chosen.size === 0}
                onClick={() => void apply()}
              >
                {busy ? '합치는 중' : `고른 ${chosen.size}개 합치기`}
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className="button"
          data-testid="ddl-close"
          onClick={close}
        >
          닫기
        </button>
      </div>
    </Modal>
  );
}
