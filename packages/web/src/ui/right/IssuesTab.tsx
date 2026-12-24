import type { Issue } from '@erdmaker/core';
import { useMemo } from 'react';
import { issueTarget, type IssueTarget } from '../../view/issue-target';
import { issueText } from '../../view/issue-text';
import {
  ISSUE_LIMIT,
  issuePlace,
  orderedIssues,
  severityText,
} from '../../view/panel';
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
      <NamingCheck />
    </>
  );
}

function Issues() {
  const loaded = useApp((state) => state.loaded);
  const revealEntity = useApp((state) => state.revealEntity);
  const revealRelationship = useApp((state) => state.revealRelationship);
  const openTab = useApp((state) => state.openTab);
  const ordered = useMemo(() => orderedIssues(loaded?.issues ?? []), [loaded]);
  if (loaded === null || ordered.length === 0) {
    return (
      <p className="panel-empty" data-testid="issue-empty">
        문제 없음
      </p>
    );
  }
  const go = (target: IssueTarget) => {
    if (target.kind === 'tab') openTab(target.id);
    else if (target.kind === 'relationship') revealRelationship(target.id);
    else revealEntity(target.id, { attribute: target.attribute });
  };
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
