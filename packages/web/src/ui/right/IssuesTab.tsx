import type { Issue } from '@erdmaker/core';
import { useMemo } from 'react';
import {
  ISSUE_LIMIT,
  issuePlace,
  orderedIssues,
  severityText,
} from '../../view/panel';
import { useApp } from '../store-context';

/** One issue: severity, place, the core's message (English) and rule (FR-15). */
export function IssueLine({
  issue,
  testId,
}: {
  issue: Issue;
  testId?: string;
}) {
  return (
    <li className={`issue-row ${issue.severity}`} data-testid={testId}>
      <span className="issue-severity">{severityText(issue)}</span>
      <span className="issue-place">{issuePlace(issue)}</span>
      <span className="issue-message" lang="en">
        {issue.message}
      </span>
      <span className="issue-rule">[{issue.rule}]</span>
    </li>
  );
}

/** The issues tab (FR-15): errors first, 200 at most, nothing to press. */
export function IssuesTab() {
  const issues = useApp((state) => state.loaded?.issues);
  const ordered = useMemo(() => orderedIssues(issues ?? []), [issues]);
  if (ordered.length === 0) {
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
        {shown.map((issue, n) => (
          <IssueLine key={n} issue={issue} testId={`issue-row-${n}`} />
        ))}
      </ul>
      {ordered.length > shown.length && (
        <p className="panel-more" data-testid="issue-more">
          외 {ordered.length - shown.length}건
        </p>
      )}
    </>
  );
}
