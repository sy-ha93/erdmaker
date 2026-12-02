import type { KeyboardEvent } from 'react';
import type { RightTab } from '../../state/store';
import { useApp } from '../store-context';
import { AttributesTab } from './AttributesTab';
import { IssuesTab } from './IssuesTab';
import { Resizer } from './Resizer';

const TABS: { tab: RightTab; label: string }[] = [
  { tab: 'attributes', label: '속성' },
  { tab: 'issues', label: '검증' },
];

/** The right panel (FR-15): the attributes and issues tabs, and its resizer (FR-10). */
export function RightPanel() {
  const width = useApp((state) => state.rightPanelWidth);
  const rightTab = useApp((state) => state.rightTab);
  const setRightTab = useApp((state) => state.setRightTab);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = rightTab === 'attributes' ? 'issues' : 'attributes';
    setRightTab(next);
    event.currentTarget
      .querySelector<HTMLButtonElement>(`[data-testid="panel-tab-${next}"]`)
      ?.focus();
  };

  return (
    <aside className="right-panel" data-testid="right-panel" style={{ width }}>
      <Resizer />
      <div className="right-panel-body">
        <div
          className="panel-tabs"
          role="tablist"
          aria-label="오른쪽 패널"
          onKeyDown={onKeyDown}
        >
          {TABS.map(({ tab, label }) => (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`panel-tab-${tab}`}
              className="tab-button"
              data-testid={`panel-tab-${tab}`}
              aria-selected={rightTab === tab}
              aria-controls="right-panel-content"
              tabIndex={rightTab === tab ? 0 : -1}
              onClick={() => setRightTab(tab)}
            >
              {label}
            </button>
          ))}
        </div>
        <div
          className="panel-content"
          id="right-panel-content"
          role="tabpanel"
          aria-labelledby={`panel-tab-${rightTab}`}
        >
          {rightTab === 'attributes' ? <AttributesTab /> : <IssuesTab />}
        </div>
      </div>
    </aside>
  );
}
