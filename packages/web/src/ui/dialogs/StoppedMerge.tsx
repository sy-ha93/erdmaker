import type {
  FolderConflict,
  FolderMergePlan,
  Issue,
  MergeSide,
} from '@erdmaker/core';
import { useEffect, useMemo, useState } from 'react';
import type { GitCommit, StoppedKind } from '../../fs/git';
import {
  mergedErrors,
  type MergeOpened,
  type MergeSession,
} from '../../state/stopped-merge';
import { issueText } from '../../view/issue-text';
import {
  answerRest,
  type Answers,
  beforeText,
  conflictTitle,
  mergeWith,
  NEXT_STEP,
  SIDE_LABEL,
  sideText,
  STOPPED_LABEL,
  undecided,
} from '../../view/stopped-merge';
import { Check } from '../right/Check';
import { useApp } from '../store-context';
import { Modal } from './Modal';

const SIDES = ['ours', 'theirs'] as const;
/** The most paths named. */
const PATH_LIMIT = 10;

const short = ({ id }: GitCommit) => id.slice(0, 7);

/** Settles the merge Git stopped in, model by model (`docs/specs/merge-screen.md`). */
export function StoppedMergeDialog() {
  const open = useApp((state) => state.merging);
  return open ? <Merging /> : null;
}

function Merging() {
  const openMerge = useApp((state) => state.openMerge);
  const setMerging = useApp((state) => state.setMerging);
  const [start, setStart] = useState<string | undefined>();
  const [opened, setOpened] = useState<MergeOpened | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    void openMerge(start).then((result) => {
      if (current) setOpened(result);
    });
    return () => {
      current = false;
    };
  }, [openMerge, start]);
  const close = () => {
    if (!busy) setMerging(false);
  };
  return (
    <Modal
      testId="dialog-stopped-merge"
      wide
      title="멈춘 병합 이어하기"
      onEscape={close}
    >
      {opened?.ok ? (
        <Settle
          session={opened.session}
          busy={busy}
          setBusy={setBusy}
          onClose={close}
        />
      ) : (
        <>
          {opened === null ? (
            <p className="dialog-text" role="status">
              Git에서 세 버전을 읽는 중…
            </p>
          ) : 'starts' in opened ? (
            <Starts
              kind={opened.kind}
              starts={opened.starts}
              onChoose={(id) => {
                setOpened(null);
                setStart(id);
              }}
            />
          ) : (
            <>
              <p
                className="dialog-text ddl-error"
                role="alert"
                data-testid="stopped-merge-problem"
              >
                {opened.message}
              </p>
              {opened.issues !== undefined && (
                <ul
                  className="ddl-issues"
                  tabIndex={0}
                  aria-label="읽지 못한 것"
                >
                  {opened.issues.map(({ side, issue }, k) => (
                    <li key={k}>
                      {SIDE_NAMES[side]} · {issue.file}:{issue.line}{' '}
                      <IssueWords issue={issue} />
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="button"
              data-testid="stopped-merge-close"
              onClick={close}
            >
              닫기
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

const SIDE_NAMES = {
  base: '갈라지기 전',
  ours: '지금 브랜치',
  theirs: '상대 커밋',
} as const;

/** Several versions to start from: which one is a person's to say. */
function Starts({
  kind,
  starts,
  onChoose,
}: {
  kind: StoppedKind;
  starts: readonly GitCommit[];
  onChoose(id: string): void;
}) {
  return (
    <>
      <p className="dialog-text">
        {kind === 'merge'
          ? '두 브랜치가 서로 여러 번 합쳐져 갈라진 자리가 여럿입니다. 어디서부터 바뀐 것으로 볼지 고르세요. 고른 자리에 따라 한쪽이 되돌린 것이 다시 나타날 수 있습니다.'
          : `병합 커밋을 ${STOPPED_LABEL[kind]}하는 중입니다. git 명령의 -m으로 준 부모를 고르세요.`}
      </p>
      <ul className="merge-starts">
        {starts.map((one) => (
          <li key={one.id}>
            <button
              type="button"
              className="button"
              data-testid={`stopped-merge-start-${short(one)}`}
              onClick={() => onChoose(one.id)}
            >
              <code>{short(one)}</code> {one.subject}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Settle({
  session,
  busy,
  setBusy,
  onClose,
}: {
  session: MergeSession;
  busy: boolean;
  setBusy(busy: boolean): void;
  onClose(): void;
}) {
  const planMerge = useApp((state) => state.planMerge);
  const writeMerge = useApp((state) => state.writeMerge);
  const { folder, kind, branch, oneSided } = session;
  const labels = SIDE_LABEL[kind];
  const [given, setGiven] = useState<Answers>(new Map());
  const { answers, merged } = useMemo(
    () => mergeWith(folder, given),
    [folder, given],
  );
  const { conflicts } = merged;
  const left = undecided(merged).length;
  const errors = useMemo(() => mergedErrors(merged), [merged]);
  /** What writing would do, and the merge it is of. */
  const [planned, setPlanned] = useState<{
    of: typeof merged;
    plan?: FolderMergePlan;
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [done, setDone] = useState<{ written: number; removed: number } | null>(
    null,
  );
  useEffect(() => {
    if (left > 0) return;
    let current = true;
    void planMerge(session, merged).then((result) => {
      if (!current) return;
      if (result.ok) setPlanned({ of: merged, plan: result.plan });
      else {
        setPlanned({ of: merged });
        setProblem(result.message);
      }
    });
    return () => {
      current = false;
    };
  }, [planMerge, session, merged, left]);
  const plan = planned?.of === merged ? planned.plan : undefined;
  const edited = plan === undefined ? [] : [...plan.edited];
  const nothing =
    plan !== undefined && plan.write.size === 0 && plan.remove.size === 0;
  const ready =
    left === 0 &&
    plan !== undefined &&
    !nothing &&
    (edited.length === 0 || overwrite) &&
    !busy;

  const answer = (next: Answers) => {
    if (busy) return;
    setGiven(next);
    setProblem(null);
    setOverwrite(false);
  };
  const write = async () => {
    if (!ready) return;
    setBusy(true);
    setProblem(null);
    const result = await writeMerge(session, merged, plan);
    setBusy(false);
    if (result.ok) {
      setDone(result);
      return;
    }
    setProblem(result.message);
    if (result.plan !== undefined) {
      setPlanned({ of: merged, plan: result.plan });
      setOverwrite(false);
    }
  };

  if (done !== null) {
    return (
      <>
        <p
          className="dialog-text"
          role="status"
          data-testid="stopped-merge-done"
        >
          합쳤습니다. 파일 {done.written}개를 쓰고 {done.removed}개를
          지웠습니다. 모델을 살펴본 뒤 {NEXT_STEP[kind]}
        </p>
        {errors.length > 0 && <Errors errors={errors} />}
        <div className="dialog-actions">
          <button
            type="button"
            className="button primary"
            data-testid="stopped-merge-close"
            onClick={onClose}
          >
            닫기
          </button>
        </div>
      </>
    );
  }

  const models = [...new Set(conflicts.map(({ model }) => model))];
  return (
    <>
      <p className="dialog-text">
        서로 다른 곳을 고친 것은 묻지 않고 합칩니다. 같은 것을 다르게 고친 것만
        고르세요. &ldquo;합치기&rdquo;를 누르기 전에는 파일을 바꾸지 않습니다.
      </p>
      <dl className="merge-sides">
        {SIDES.map((side) => (
          <div key={side}>
            <dt>{labels[side]}</dt>
            <dd>
              {side === 'ours' && branch !== null && `${branch} · `}
              <code>{short(session[side])}</code> {session[side].subject}
            </dd>
          </div>
        ))}
      </dl>
      {oneSided.length > 0 && (
        <p className="dialog-note" data-testid="stopped-merge-one-sided">
          한쪽에만 있는 모델은 Git이 둔 그대로 둡니다:{' '}
          {oneSided.map(({ id }) => id).join(', ')}
        </p>
      )}
      <div className="merge-bar">
        <span role="status" data-testid="stopped-merge-count">
          {conflicts.length === 0
            ? '정할 것이 없습니다'
            : `정할 것 ${conflicts.length} · 남은 것 ${left}`}
        </span>
        {left > 0 &&
          SIDES.map((side) => (
            <button
              key={side}
              type="button"
              className="button small"
              data-testid={`stopped-merge-rest-${side}`}
              onClick={() => answer(answerRest(folder, answers, side))}
            >
              나머지는 {labels[side]}
            </button>
          ))}
      </div>
      {conflicts.length > 0 && (
        <ul
          className="merge-list conflicts"
          data-testid="stopped-merge-conflicts"
          tabIndex={0}
          aria-label="정할 것"
        >
          {conflicts.map((one) => (
            <Conflict
              key={one.key}
              one={one}
              labels={labels}
              model={models.length > 1 ? one.model : undefined}
              onAnswer={(side) => answer(new Map(answers).set(one.key, side))}
            />
          ))}
        </ul>
      )}
      {errors.length > 0 && left === 0 && <Errors errors={errors} />}
      {plan !== undefined && left === 0 && (
        <p className="dialog-text" data-testid="stopped-merge-plan">
          {nothing
            ? `폴더가 이미 합친 모델과 같습니다. ${NEXT_STEP[kind]}`
            : `파일 ${plan.write.size}개를 쓰고 ${plan.remove.size}개를 지웁니다.`}
        </p>
      )}
      {edited.length > 0 && left === 0 && (
        <div className="merge-edited" data-testid="stopped-merge-edited">
          <p>
            Git이 둔 뒤에 바뀐 파일입니다. 합치면 고친 것이 사라집니다:{' '}
            <code>{edited.slice(0, PATH_LIMIT).join(', ')}</code>
            {edited.length > PATH_LIMIT &&
              ` 외 ${edited.length - PATH_LIMIT}개`}
          </p>
          <label className="merge-row">
            <Check
              data-testid="stopped-merge-overwrite"
              checked={overwrite}
              locked={busy}
              onToggle={setOverwrite}
            />
            이 파일들을 덮어씁니다
          </label>
        </div>
      )}
      {problem !== null && (
        <p
          className="dialog-text ddl-error"
          role="alert"
          data-testid="stopped-merge-problem"
        >
          {problem}
        </p>
      )}
      <div className="dialog-actions">
        <button
          type="button"
          className="button"
          data-testid="stopped-merge-close"
          aria-disabled={busy ? true : undefined}
          onClick={onClose}
        >
          닫기
        </button>
        <button
          type="button"
          className="button primary"
          data-testid="stopped-merge-write"
          aria-disabled={ready ? undefined : true}
          // No await before it: the permission request needs this click.
          onClick={() => void write()}
        >
          {busy ? '쓰는 중' : '합치기'}
        </button>
      </div>
    </>
  );
}

function IssueWords({ issue }: { issue: Issue }) {
  const { text, detail } = issueText(issue);
  return (
    <>
      {text}
      {detail !== undefined && ` (${detail})`}
    </>
  );
}

function Errors({ errors }: { errors: ReturnType<typeof mergedErrors> }) {
  return (
    <div data-testid="stopped-merge-errors">
      <p className="dialog-text ddl-error">
        합친 모델에 오류가 {errors.length}개 있습니다. 합친 뒤에 고쳐야 합니다.
      </p>
      <ul className="ddl-issues" tabIndex={0} aria-label="합친 모델의 오류">
        {errors.map((issue, k) => (
          <li key={k}>
            {issue.file} · <IssueWords issue={issue} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Conflict({
  one: { key, conflict },
  labels,
  model,
  onAnswer,
}: {
  one: FolderConflict;
  labels: Record<MergeSide, string>;
  model: string | undefined;
  onAnswer(side: MergeSide): void;
}) {
  const before = beforeText(conflict);
  return (
    <li>
      <fieldset
        className="merge-conflict"
        data-testid={`conflict-${key}`}
        data-taken={conflict.taken}
      >
        <legend>
          {model !== undefined && `${model} · `}
          {conflictTitle(conflict)}
        </legend>
        {before !== undefined && (
          <p className="merge-before">갈라지기 전: {before}</p>
        )}
        {SIDES.map((side) => (
          <label key={side} className="merge-choice">
            <input
              type="radio"
              name={key}
              checked={conflict.taken === side}
              data-testid={`conflict-${key}-${side}`}
              onChange={() => onAnswer(side)}
            />
            <span className="merge-choice-side">{labels[side]}</span>
            <span className="merge-choice-value">
              {sideText(conflict, side)}
            </span>
          </label>
        ))}
      </fieldset>
    </li>
  );
}
