import { useRef, type KeyboardEvent } from 'react';
import { tabLabel, tabTestId } from './labels';
import { useApp } from './store-context';

/**
 * The open tabs above the canvas (FR-12 "탭 줄"): in the order opened,
 * each with a close button but the last one left. Left and right arrows go
 * to the neighbouring tab.
 */
export function TabBar() {
  const tabs = useApp((state) => state.tabs);
  const activeTab = useApp((state) => state.activeTab);
  const loaded = useApp((state) => state.loaded);
  const openTab = useApp((state) => state.openTab);
  const closeTab = useApp((state) => state.closeTab);
  const list = useRef<HTMLDivElement>(null);
  const names = tabs.map((tab) => tabLabel({ loaded }, tab));

  const onKeyDown = (event: KeyboardEvent, at: number) => {
    const step =
      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = tabs[(at + step + tabs.length) % tabs.length];
    openTab(next);
    list.current
      ?.querySelector<HTMLElement>(`[data-testid="${tabTestId(next)}"]`)
      ?.focus();
  };

  return (
    <div
      className="tab-bar"
      role="tablist"
      aria-label="열린 주제영역"
      data-testid="tab-bar"
      ref={list}
    >
      {tabs.map((tab, at) => {
        const selected = tab === activeTab;
        return (
          <div className="tab" role="presentation" key={tab}>
            <button
              type="button"
              role="tab"
              className="tab-button"
              data-testid={tabTestId(tab)}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => openTab(tab)}
              onKeyDown={(event) => onKeyDown(event, at)}
            >
              {names[at]}
            </button>
            {tabs.length > 1 && (
              <button
                type="button"
                className="tab-close"
                data-testid={`${tabTestId(tab)}-close`}
                aria-label={`${names[at]} 닫기`}
                onClick={() => closeTab(tab)}
              >
                ×
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
