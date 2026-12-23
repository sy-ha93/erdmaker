import type { KeyboardEvent } from 'react';
import type { RightTab } from '../../state/store';
import { DeleteHost } from '../dialogs/Delete';
import { useApp } from '../store-context';
import { useRightPanelWidth } from '../window-width';
import { AttributesTab } from './AttributesTab';
import { ChatTab } from './ChatTab';
import { IssuesTab } from './IssuesTab';
import { NewEntityForm } from './NewEntityForm';
import { Resizer } from './Resizer';

const TABS: { tab: RightTab; label: string }[] = [
  { tab: 'attributes', label: '속성' },
  { tab: 'issues', label: '검증' },
  { tab: 'chat', label: 'AI' },
];

/**
 * The right panel (FR-15): the attributes, issues and AI tabs, and its resizer
 * (FR-10). The new entity form takes the attributes tab's place while open
 * (F10 FR-09); under another tab it is hidden, not dropped, so its text,
 * ID and error are there again on the way back.
 */
export function RightPanel() {
  const { width } = useRightPanelWidth(
    useApp((state) => state.rightPanelWidth),
  );
  const rightTab = useApp((state) => state.rightTab);
  const setRightTab = useApp((state) => state.setRightTab);
  const newEntity = useApp((state) => state.newEntity);
  const model = useApp((state) => state.loaded?.model);
  const formOpen = newEntity !== null && model !== undefined;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : TABS.length - 1;
    const at = TABS.findIndex(({ tab }) => tab === rightTab);
    const next = TABS[(at + step) % TABS.length]!.tab;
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
          {formOpen && (
            <div hidden={rightTab !== 'attributes'}>
              <NewEntityForm model={model} make={newEntity.make} />
            </div>
          )}
          {rightTab === 'issues' && <IssuesTab />}
          {rightTab === 'chat' && <ChatTab />}
          {rightTab === 'attributes' && !formOpen && <AttributesTab />}
        </div>
      </div>
      <DeleteHost />
    </aside>
  );
}
