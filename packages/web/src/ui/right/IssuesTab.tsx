import type { Issue } from '@erdmaker/core';
import { useDeferredValue, useMemo } from 'react';
import { dialectOf, exportText } from '../../view/ddl';
import { issueTarget, targetName } from '../../view/issue-target';
import { issueText, problemText } from '../../view/issue-text';
import {
  ISSUE_LIMIT,
  issuePlace,
  orderedIssues,
  severityText,
} from '../../view/panel';
import { useGoToIssue } from '../go-to-issue';
import { useApp } from '../store-context';
import { NamingCheck } from './NamingCheck';

/**
 * One issue: severity, place, what it is and its rule (FR-15); the core's
 * English follows where the Korean does not say all of it.
 * With `onGo`, a button that goes to what it is about (F11).
 */
export function IssueLine({
  issue,
  testId,
  onGo,
}: {
  issue: Issue;
  testId?: string;
  onGo?: () => void;
}) {
  const { text, detail } = issueText(issue);
  const parts = (
    <>
      <span className="issue-severity">{severityText(issue)}</span>
      <span className="issue-place">{issuePlace(issue)}</span>
      <span className="issue-message">
        {text}
        {detail !== undefined && <span lang="en"> — {detail}</span>}
      </span>
      <span className="issue-rule">[{issue.rule}]</span>
    </>
  );
  if (onGo === undefined) {
    return (
      <li className={`issue-row ${issue.severity}`} data-testid={testId}>
        {parts}
      </li>
    );
  }
  return (
    <li className={`issue-row ${issue.severity} goes`} data-testid={testId}>
      <button
        type="button"
        className="issue-go"
        data-testid={testId === undefined ? undefined : `${testId}-go`}
        onClick={onGo}
      >
        {parts}
      </button>
    </li>
  );
}

/**
 * The issues tab (FR-15): errors first, 200 at most. Pressing one goes to its
 * entity (and attribute), relationship or tab on the canvas (F11); this tab
 * stays open, so the next one can be pressed.
 */
export function IssuesTab() {
  return (
    <>
      <Issues />
      <DdlErrors />
      <NamingCheck />
    </>
  );
}

function Issues() {
  const loaded = useApp((state) => state.loaded);
  const go = useGoToIssue();
  const ordered = useMemo(() => orderedIssues(loaded?.issues ?? []), [loaded]);
  if (loaded === null || ordered.length === 0) {
    return (
      <p className="panel-empty" data-testid="issue-empty">
        문제 없음
      </p>
    );
  }
  const shown = ordered.slice(0, ISSUE_LIMIT);
  return (
    <>
      <ul className="issue-list" data-testid="issue-list">
        {shown.map((issue, n) => {
          const target = issueTarget(loaded.model, issue);
          return (
            <IssueLine
              key={n}
              issue={issue}
              testId={`issue-row-${n}`}
              onGo={target === null ? undefined : () => go(target)}
            />
          );
        })}
      </ul>
      {ordered.length > shown.length && (
        <p className="panel-more" data-testid="issue-more">
          외 {ordered.length - shown.length}건
        </p>
      )}
    </>
  );
}

/** What keeps the DDL from being made of a model the validation passes (U-09). */
function DdlErrors() {
  const loaded = useDeferredValue(useApp((state) => state.loaded));
  const go = useGoToIssue();
  const errors = useMemo(() => {
    if (loaded === null) return [];
    if (loaded.issues.some(({ severity }) => severity === 'error')) return [];
    const { model } = loaded;
    return exportText(model, 'ddl', dialectOf(model), 'logical').issues.filter(
      ({ severity }) => severity === 'error',
    );
  }, [loaded]);
  if (loaded === null || errors.length === 0) return null;
  return (
    <section className="panel-section" data-testid="ddl-errors">
      <h3 className="panel-section-title">
        DDL을 만들려면 고칠 것 {errors.length}
      </h3>
      <ul className="issue-list">
        {errors.slice(0, ISSUE_LIMIT).map((issue, n) => {
          const target = issueTarget(loaded.model, issue);
          const parts = (
            <>
              <span className="issue-severity">오류</span>
              <span className="issue-place">
                {target === null
                  ? issue.file
                  : targetName(loaded.model, target)}
              </span>
              <span className="issue-message">{problemText(issue).text}</span>
            </>
          );
          return (
            <li
              key={n}
              className={`issue-row error${target === null ? '' : ' goes'}`}
              data-testid={`ddl-error-${n}`}
            >
              {target === null ? (
                parts
              ) : (
                <button
                  type="button"
                  className="issue-go"
                  onClick={() => go(target)}
                >
                  {parts}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {errors.length > ISSUE_LIMIT && (
        <p className="panel-more">외 {errors.length - ISSUE_LIMIT}건</p>
      )}
    </section>
  );
}
