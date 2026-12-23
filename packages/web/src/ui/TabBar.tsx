import { useContext, useRef, type KeyboardEvent } from 'react';
import { tabDisplay } from '../state/tabs';
import { newEntityBatch } from '../view/edit-commands';
import { AutoLayout } from './AutoLayout';
import { CanvasBridgeContext } from './canvas/bridge';
import { CloseIcon } from './icons';
import { tabLabel, tabTestId } from './labels';
import { canEdit } from './right/editable';
import { useApp, useAppStore } from './store-context';

/**
 * The open tabs above the canvas (FR-12 "탭 줄"): in the order opened,
 * each with a close button but the last one left. Left and right arrows go
 * to the neighbouring tab. "자동 배치" (F12) and "엔터티 추가" (F10 FR-09)
 * end the row.
 */
export function TabBar() {
  return (
    <div className="tab-row">
      <TabList />
      <AutoLayout />
      <AddEntity />
    </div>
  );
}

/**
 * "엔터티 추가" (F10 FR-09): outside the canvas, so the empty tab's cover
 * does not hide it. It opens the new entity form for the tab open now, at
 * the canvas center seen now; the grid to pin is read when 만들기 is
 * pressed, off the model then. A second click while the form is open
 * keeps what was typed and takes the new tab and center.
 */
function AddEntity() {
  const store = useAppStore();
  const bridge = useContext(CanvasBridgeContext);
  const editable = useApp(
    (state) => state.activeTab !== null && canEdit(state),
  );
  const openNewEntity = useApp((state) => state.openNewEntity);
  const onClick = () => {
    const tab = store.getState().activeTab;
    if (!editable || tab === null) return;
    const center = bridge?.flowCenter() ?? null;
    openNewEntity((fields) => {
      const { loaded, display } = store.getState();
      // The form is shown only with a model.
      const model = loaded!.model;
      const { level } = tabDisplay(model, tab, display[tab]);
      return newEntityBatch(model, tab, level, center, fields);
    });
  };
  return (
    <button
      type="button"
      className="button small add-entity"
      data-testid="add-entity"
      aria-disabled={editable ? undefined : true}
      onClick={onClick}
    >
      엔터티 추가
    </button>
  );
}

function TabList() {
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
                title="닫기"
                onClick={() => closeTab(tab)}
              >
                <CloseIcon />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
