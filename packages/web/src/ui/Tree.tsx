import { useMemo, useState, type KeyboardEvent } from 'react';
import { ALL_TAB } from '../state/tabs';
import { treeOf, type TreeGroup } from '../view/tree';
import { AreasDialog } from './dialogs/Areas';
import { ChevronDownIcon, ChevronRightIcon } from './icons';
import { useApp } from './store-context';

/** Enter and Space act as a click on a tree row. */
const onActivate = (act: () => void) => (event: KeyboardEvent<HTMLElement>) => {
  if (event.target !== event.currentTarget) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    act();
  }
};

/** Groups → subject areas (FR-11); a click opens the area as a tab. */
export function Tree() {
  const model = useApp((state) => state.loaded?.model);
  const filter = useApp((state) => state.schemaFilter);
  const activeTab = useApp((state) => state.activeTab);
  const openTab = useApp((state) => state.openTab);
  const tree = useMemo(
    () => (model === undefined ? undefined : treeOf(model, filter)),
    [model, filter],
  );
  const [managing, setManaging] = useState(false);
  if (tree === undefined) return null;
  return (
    <>
      <ul className="tree" role="tree" aria-label="주제영역" data-testid="tree">
        <li
          className="tree-row"
          role="treeitem"
          tabIndex={0}
          aria-selected={activeTab === ALL_TAB}
          data-testid="tree-all"
          onClick={() => openTab(ALL_TAB)}
          onKeyDown={onActivate(() => openTab(ALL_TAB))}
        >
          <span className="tree-name">전체</span>
          <span className="tree-count">{tree.all}</span>
        </li>
        {tree.groups.map((group) => (
          <Group
            key={group.id ?? ''}
            group={group}
            activeTab={activeTab}
            openTab={openTab}
          />
        ))}
      </ul>
      <button
        type="button"
        className="button small tree-manage"
        data-testid="areas-manage"
        onClick={() => setManaging(true)}
      >
        주제영역 관리
      </button>
      {managing && <AreasDialog onClose={() => setManaging(false)} />}
    </>
  );
}

function Group({
  group,
  activeTab,
  openTab,
}: {
  group: TreeGroup;
  activeTab: string | null;
  openTab(tab: string): void;
}) {
  const [open, setOpen] = useState(true);
  const toggle = () => setOpen(!open);
  return (
    <li
      className="tree-group"
      role="treeitem"
      tabIndex={0}
      aria-expanded={open}
      aria-selected={false}
      data-testid={
        group.id === null ? 'tree-group-none' : `tree-group-${group.id}`
      }
      onKeyDown={onActivate(toggle)}
    >
      <div className="tree-row tree-group-head" onClick={toggle}>
        <span className="tree-caret" aria-hidden="true">
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
        </span>
        <span className="tree-name">{group.name}</span>
      </div>
      {open && (
        <ul role="group">
          {group.areas.map((area) => (
            <li
              key={area.id}
              className="tree-row tree-area"
              role="treeitem"
              tabIndex={0}
              aria-selected={activeTab === area.id}
              data-testid={`tree-area-${area.id}`}
              onClick={() => openTab(area.id)}
              onKeyDown={onActivate(() => openTab(area.id))}
            >
              <span className="tree-name">{area.name}</span>
              <span
                className="tree-count"
                data-testid={`tree-area-${area.id}-count`}
              >
                {area.count}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
