import { orderedIssues } from '../../view/panel';
import { IssueLine } from '../right/IssuesTab';
import { useApp } from '../store-context';

/**
 * The model could not be read (FR-06, P-39): the words and its issues. The
 * `issue-*` test IDs belong to the issues tab alone.
 */
export function ModelError() {
  const issues = useApp((state) => state.loaded?.issues);
  return (
    <div className="state-screen" data-testid="screen-model-error">
      <div className="card state-card">
        <p className="state-title">모델을 읽지 못했습니다</p>
        {issues !== undefined && issues.length > 0 && (
          <ul className="issue-list">
            {orderedIssues(issues).map((issue, n) => (
              <IssueLine key={n} issue={issue} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
