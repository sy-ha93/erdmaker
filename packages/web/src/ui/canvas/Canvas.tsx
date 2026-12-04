import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  type NodeChangeset,
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { markCanvasReady } from '../../state/marks';
import {
  canvasActivity,
  centerOn,
  createTabViewports,
  MAX_ZOOM,
  MIN_ZOOM,
  tierOf,
  type TabViewports,
  type ViewportPlan,
} from '../../state/viewport';
import { buildView, type CanvasView } from '../../view/view';
import { useApp } from '../store-context';
import { Legend } from './Legend';
import { nodeTypes, type CanvasNode } from './nodes';
import { RelationshipLayer } from './RelationshipLayer';
import { useTier } from './tier';
import { ZoomButtons } from './ZoomButtons';

const EMPTY: CanvasView = { tab: null, nodes: [], edges: [] };

/** The open tab's view, as `__erd.view()` gives it (FR-18). */
function useCanvasView(): CanvasView {
  const model = useApp((state) => state.loaded?.model);
  const tab = useApp((state) => state.activeTab);
  const names = useApp((state) => state.names);
  const level = useApp((state) => state.level);
  const filter = useApp((state) => state.schemaFilter);
  return useMemo(
    () =>
      model === undefined || tab === null
        ? EMPTY
        : buildView(model, { tab, names, level, filter }),
    [model, tab, names, level, filter],
  );
}

/**
 * The canvas (FR-12~FR-14): React Flow draws the boxes, our layer the
 * lines. Each tab of each model is its own flow, so a tab shown again
 * starts from its kept viewport.
 */
export function Canvas() {
  const [viewports] = useState(createTabViewports);
  const key = useApp((state) =>
    state.model === null || state.activeTab === null
      ? null
      : `${state.generation.folder}\u0000${state.model}\u0000${state.activeTab}`,
  );
  if (key === null) return null;
  return (
    <ReactFlowProvider key={key}>
      <Flow tabKey={key} viewports={viewports} />
    </ReactFlowProvider>
  );
}

/**
 * How "화면 맞춤" fits the drawing: a 10% margin. React Flow reads a bare
 * number as pixels, so the ratio is written with its unit.
 */
const FIT = { padding: '10%', minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM } as const;

function Flow({
  tabKey,
  viewports,
}: {
  tabKey: string;
  viewports: TabViewports;
}) {
  const view = useCanvasView();
  const names = useApp((state) => state.names);
  const focus = useApp((state) => state.focus);
  const fitRequest = useApp((state) => state.fitRequest);
  const select = useApp((state) => state.select);
  const setZoom = useApp((state) => state.setZoom);
  const tier = useTier();
  const rf = useReactFlow<CanvasNode>();
  const initialized = useNodesInitialized();
  const frame = useRef<HTMLDivElement>(null);
  const entered = useRef(false);
  const fitsSeen = useRef(fitRequest);
  const loaded = useApp((state) => state.loaded);
  // The ends of viewport moves still running: React Flow may never settle
  // them once this flow is unmounted, and the canvas would never be idle.
  const pending = useRef(new Set<() => void>());
  useEffect(() => {
    const ends = pending.current;
    return () => {
      for (const end of [...ends]) end();
    };
  }, []);

  const nodes = useMemo(
    () =>
      view.nodes.map((node): CanvasNode => ({
        id: node.id,
        type: node.kind,
        position: { x: node.x, y: node.y },
        // The sizes are known (FR-12): React Flow needs not wait to measure them.
        width: node.width,
        height: node.height,
        measured: { width: node.width, height: node.height },
        data: { node, names },
        draggable: false,
        connectable: false,
        selectable: node.kind !== 'subtype',
        focusable: node.kind !== 'subtype',
      })),
    [view, names],
  );

  const record = useCallback(
    (viewport: Viewport) => {
      viewports.save(tabKey, viewport);
      setZoom(viewport.zoom, tierOf(viewport.zoom));
    },
    [viewports, tabKey, setZoom],
  );

  const begin = useCallback(() => {
    const end = canvasActivity.begin();
    const once = () => {
      if (!pending.current.delete(once)) return;
      end();
    };
    pending.current.add(once);
    return once;
  }, []);

  const apply = useCallback(
    (plan: ViewportPlan) => {
      if (plan.kind === 'none') return;
      const end = begin();
      const done = () => {
        record(rf.getViewport());
        end();
      };
      if (plan.kind === 'fit') {
        if (view.nodes.length === 0) done();
        else void rf.fitView(FIT).then(done, done);
        return;
      }
      const target =
        plan.kind === 'restore'
          ? plan.viewport
          : centerOn(
              plan.box,
              plan.zoom,
              frame.current?.clientWidth ?? 0,
              frame.current?.clientHeight ?? 0,
            );
      void rf.setViewport(target).then(done, done);
    },
    [rf, record, begin, view.nodes.length],
  );

  const boxOf = useCallback(
    (entity: string) =>
      view.nodes.find((node) => node.id === entity && node.kind !== 'subtype'),
    [view],
  );

  // Entering the tab: center a reveal, else the kept viewport, else fit
  // (FR-14); later, a reveal of an entity of this tab.
  useEffect(() => {
    const entering = !entered.current;
    entered.current = true;
    apply(viewports.plan(tabKey, entering, focus, boxOf));
  }, [apply, viewports, tabKey, focus, boxOf]);

  useEffect(() => {
    if (fitsSeen.current === fitRequest) return;
    fitsSeen.current = fitRequest;
    apply({ kind: 'fit' });
  }, [apply, fitRequest]);

  // The first screen is drawn two frames after the nodes are known (P-02);
  // again after each read of the model, which may be the one marked loaded.
  useEffect(() => {
    if (!initialized && view.nodes.length > 0) return;
    const end = canvasActivity.begin();
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        markCanvasReady();
        end();
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      end();
    };
  }, [initialized, view.nodes.length, loaded]);

  const onNodesChange = useCallback(
    (changes: NodeChangeset<CanvasNode>) => {
      // Enter on a focused box, or a click: React Flow asks to select it.
      for (const change of changes.getByType('select')) {
        if (change.selected && !change.id.startsWith('subtype:')) {
          select({ entity: change.id });
        }
      }
    },
    [select],
  );

  const zoomBy = useCallback(
    (zoom: (options?: { duration?: number }) => Promise<boolean>) => {
      const end = begin();
      const done = () => {
        record(rf.getViewport());
        end();
      };
      void zoom().then(done, done);
    },
    [rf, record, begin],
  );

  return (
    <div className="canvas" ref={frame} data-testid="canvas" data-tier={tier}>
      <ReactFlow<CanvasNode>
        nodes={nodes}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onPaneClick={() => select(null)}
        onMoveEnd={(_, viewport) => record(viewport)}
        onlyRenderVisibleElements
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        nodesDraggable={false}
        nodesConnectable={false}
        autoPanOnNodeFocus={false}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} color="#c9d2df" />
        <RelationshipLayer edges={view.edges} />
        <ZoomButtons
          onZoomIn={() => zoomBy(rf.zoomIn)}
          onZoomOut={() => zoomBy(rf.zoomOut)}
        />
        <Legend />
        {/* React Flow sets the minimap's own data-testid; ours is around it. */}
        <div className="minimap-place" data-testid="minimap">
          <MiniMap
            pannable
            position="bottom-right"
            ariaLabel="미니맵"
            nodeColor={(node) =>
              node.type === 'subtype' ? 'transparent' : '#dde3ec'
            }
          />
        </div>
      </ReactFlow>
    </div>
  );
}
