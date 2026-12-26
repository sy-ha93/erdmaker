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
  BASE_LABEL,
  COMMIT_LABEL,
  type Answers,
  type Asked,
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
import { focusNext } from '../right/focus-next';
import { useApp } from '../store-context';
import { Modal } from './Modal';

const SIDES = ['ours', 'theirs'] as const;

const sideName = (kind: StoppedKind, side: 'base' | MergeSide) =>
  side === 'base' ? BASE_LABEL[kind] : SIDE_LABEL[kind][side];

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
                focusNext('dialog-stopped-merge');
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
              {opened.unread !== undefined && (
                <ul
                  className="ddl-issues"
                  tabIndex={0}
                  aria-label="읽지 못한 것"
                >
                  {opened.unread.issues.map(({ side, issue }, k) => (
                    <li key={k}>
                      {sideName(opened.unread!.kind, side)} · {issue.file}:
                      {issue.line} <IssueWords issue={issue} />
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
  const [{ given, asked }, setGiven] = useState<{
    given: Answers;
    asked: Asked;
  }>({ given: new Map(), asked: new Map() });
  const { answers, merged } = useMemo(
    () => mergeWith(folder, given, asked),
    [folder, given, asked],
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
  const [done, setDone] = useState<{
    written: number;
    removed: number;
    guessed: readonly string[];
  } | null>(null);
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

  const answer = (next: Answers, met: Asked = new Map()) => {
    if (busy) return;
    const seen = conflicts.map((one) => [one.key, one] as const);
    setGiven({ given: next, asked: new Map([...asked, ...seen, ...met]) });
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
      setDone({ ...result, guessed: plan.guessed });
      focusNext('stopped-merge-close');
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
        {done.guessed.length > 0 && <Guessed paths={done.guessed} />}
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
            <dt>{side === 'theirs' ? COMMIT_LABEL[kind] : labels[side]}</dt>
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
              onClick={() => {
                const rest = answerRest(folder, answers, side);
                answer(rest.answers, rest.asked);
                // This button goes with the last question.
                focusNext('stopped-merge-write');
              }}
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
              kind={kind}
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
      {plan !== undefined && left === 0 && plan.guessed.length > 0 && (
        <Guessed paths={plan.guessed} />
      )}
      {edited.length > 0 && left === 0 && (
        <div className="merge-edited" data-testid="stopped-merge-edited">
          <p>Git이 둔 뒤에 바뀐 파일입니다. 합치면 고친 것이 사라집니다.</p>
          <Paths paths={edited} label="덮어쓸 파일" />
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

/** The dictionaries that go, which no person put there. */
function Guessed({ paths }: { paths: readonly string[] }) {
  return (
    <div data-testid="stopped-merge-guessed">
      <p className="dialog-text">
        이름이 바뀐 폴더로 Git이 옮겨 둔 사전 파일은 지웁니다. 담긴 항목은 합친
        사전에 있습니다.
      </p>
      <Paths paths={paths} label="지우는 사전 파일" />
    </div>
  );
}

function Paths({ paths, label }: { paths: readonly string[]; label: string }) {
  return (
    <ul className="ddl-issues" tabIndex={0} aria-label={label}>
      {paths.map((path) => (
        <li key={path}>
          <code>{path}</code>
        </li>
      ))}
    </ul>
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
  kind,
  model,
  onAnswer,
}: {
  one: FolderConflict;
  kind: StoppedKind;
  model: string | undefined;
  onAnswer(side: MergeSide): void;
}) {
  const labels = SIDE_LABEL[kind];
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
          <p className="merge-before">
            {BASE_LABEL[kind]}: {before}
          </p>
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
