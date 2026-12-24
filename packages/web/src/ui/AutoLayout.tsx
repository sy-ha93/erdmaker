import type { ReadonlyModel } from '@erdmaker/core';
import { useEffect, useRef, useState } from 'react';
import { layoutGraph, type Graph, type Places } from '../layout/graph';
import { runInWorker, type ArrangeRunner } from '../layout/run';
import { canvasActivity } from '../state/viewport';
import { ALL_TAB } from '../state/tabs';
import { tabEntities } from '../view/view';
import { canEdit } from './right/editable';
import { useApp, useAppStore } from './store-context';

/** The layout a command names: the tab's area, or none for the whole model. */
const layoutOfTab = (tab: string) =>
  tab === ALL_TAB ? {} : { subjectArea: tab };

/**
 * One `layout.placeNodes` for the whole tab (F12), or `null` with nothing to
 * place. Entities gone since the arrangement began are left out; the lines'
 * old sides and waypoints go.
 */
export function arrangeCommand(
  model: ReadonlyModel,
  tab: string,
  places: Places,
) {
  const nodes = Object.fromEntries(
    tabEntities(model, tab)
      .filter(({ id }) => Object.hasOwn(places, id))
      .map(({ id }) => [id, places[id]!]),
  );
  if (Object.keys(nodes).length === 0) return null;
  return {
    type: 'layout.placeNodes',
    ...layoutOfTab(tab),
    nodes,
    resetEdges: true,
  } as const;
}

/** Whether a box both graphs have is of another size. */
function resized(before: Graph, after: Graph): boolean {
  const sizes = new Map(before.boxes.map((box) => [box.id, box]));
  return after.boxes.some(({ id, width, height }) => {
    const box = sizes.get(id);
    return box !== undefined && (box.width !== width || box.height !== height);
  });
}

/**
 * "자동 배치" (F12): arranges the open tab's boxes off the page's thread and
 * writes the places as one command, so one undo brings the old ones back.
 * Meanwhile the button shows how far it is, and a press stops it.
 */
export function AutoLayout({ run = runInWorker }: { run?: ArrangeRunner }) {
  const store = useAppStore();
  const editable = useApp(
    (state) => state.activeTab !== null && canEdit(state),
  );
  const [percent, setPercent] = useState<number | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const start = async () => {
    const { activeTab: tab, edit, generation, execute } = store.getState();
    if (tab === null) return;
    const stop = new AbortController();
    running.current = stop;
    const idle = canvasActivity.begin();
    setPercent(0);
    /** The model this began on is still the one shown. */
    const here = () => {
      const now = store.getState().generation;
      return now.folder === generation.folder && now.model === generation.model;
    };
    try {
      // The write permission is asked within the click, by a command that
      // changes nothing: after a long arrangement the click no longer counts.
      if (edit.permission === 'prompt') {
        const asked = await execute({
          type: 'layout.update',
          ...layoutOfTab(tab),
        });
        if (!asked.ok) return;
      }
      const model = store.getState().loaded?.model;
      if (model === undefined || !here()) return;
      let graph = layoutGraph(model, tab);
      let places: Places | null;
      let now: ReturnType<typeof store.getState>;
      for (;;) {
        if (graph.boxes.length === 0) return;
        places = await run(
          graph,
          ({ done, total }) =>
            setPercent(total === 0 ? 0 : Math.floor((done / total) * 100)),
          stop.signal,
        );
        now = store.getState();
        if (places === null || now.loaded === null || !here()) return;
        // A box that grew meanwhile would lie over the one below it.
        const next = layoutGraph(now.loaded.model, tab);
        if (!resized(graph, next)) break;
        graph = next;
      }
      const command = arrangeCommand(now.loaded.model, tab, places);
      if (command === null) return;
      const result = await now.execute(command);
      const after = store.getState();
      if (result.ok && after.activeTab === tab) after.fitView();
    } catch (error) {
      store
        .getState()
        .refuse(
          `배치하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`,
        );
    } finally {
      running.current = null;
      setPercent(null);
      idle();
    }
  };

  const busy = percent !== null;
  return (
    <button
      type="button"
      className="button small add-entity"
      data-testid="auto-layout"
      title={
        busy
          ? '자동 배치 멈추기'
          : '이 탭의 상자를 관계에 따라 다시 놓습니다. 실행 취소로 되돌립니다'
      }
      aria-disabled={busy || editable ? undefined : true}
      onClick={() => {
        if (busy) running.current?.abort();
        else if (editable) void start();
      }}
    >
      {busy ? `멈추기 ${percent}%` : '자동 배치'}
    </button>
  );
}
