import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  ViewportPortal,
  type NodeChangeset,
  type OnNodeDrag,
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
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
import { placeNodesCommand } from '../../view/edit-commands';
import { comparisonOf, shownModel } from '../../view/compare';
import { lineEnds, neighbors } from '../../view/focus';
import { boxAt, LINE_REACH, lineAt } from '../../view/hit';
import { buildView, type CanvasView } from '../../view/view';
import { canEdit } from '../right/editable';
import { relate } from '../relate';
import { useApp, useAppStore } from '../store-context';
import { CanvasBridgeContext } from './bridge';
import {
  ConnectContext,
  type ConnectActions,
  type Connecting,
} from './Connector';
import { ComparisonContext } from './comparison';
import { arrowStep, dropPlace, reuseEdges, withDrag, type Drag } from './drag';
import { Legend } from './Legend';
import { nodeTypes, type CanvasNode } from './nodes';
import { RelationshipLayer } from './RelationshipLayer';
import { useTier } from './tier';
import { ZoomButtons } from './ZoomButtons';

const EMPTY: CanvasView = { tab: null, nodes: [], edges: [] };

/** How far (px) a press moves before it is a drag (React Flow's default is 1). */
const NODE_DRAG_THRESHOLD = 4;

/** The open tab's view, as `__erd.view()` gives it (FR-18). */
function useCanvasView(): CanvasView {
  const model = useApp(shownModel);
  const tab = useApp((state) => state.activeTab);
  const names = useApp((state) => state.names);
  const level = useApp((state) => state.level);
  const filter = useApp((state) => state.schemaFilter);
  const outside = useApp((state) => state.outside);
  return useMemo(
    () =>
      model === undefined || tab === null
        ? EMPTY
        : buildView(model, { tab, names, level, filter, outside }),
    [model, tab, names, level, filter, outside],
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
  const comparison = useApp(comparisonOf);
  if (key === null) return null;
  return (
    <ReactFlowProvider key={key}>
      <ComparisonContext value={comparison}>
        <Flow tabKey={key} viewports={viewports} />
      </ComparisonContext>
    </ReactFlowProvider>
  );
}

/** The line being drawn, from the parent's box to the pointer, and the box it would end at. */
function ConnectLine({
  nodes,
  connecting: { from, to, inside },
}: {
  nodes: CanvasView['nodes'];
  connecting: Connecting;
}) {
  const start = nodes.find((node) => node.id === from);
  if (start === undefined) return null;
  const target = inside ? boxAt(nodes, to, from) : null;
  return (
    <ViewportPortal>
      <svg className="connecting" data-testid="connecting">
        <path
          d={`M${start.x + start.width} ${start.y + start.height / 2}L${to.x} ${to.y}`}
        />
        {target !== null && (
          <rect
            data-testid={`connect-target-${target.id}`}
            x={target.x}
            y={target.y}
            width={target.width}
            height={target.height}
            rx={3}
          />
        )}
      </svg>
    </ViewportPortal>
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
  const level = useApp((state) => state.level);
  const focus = useApp((state) => state.focus);
  const fitRequest = useApp((state) => state.fitRequest);
  const store = useAppStore();
  const select = useApp((state) => state.select);
  const selectRelationship = useApp((state) => state.selectRelationship);
  const execute = useApp((state) => state.execute);
  const editable = useApp(canEdit);
  const setZoom = useApp((state) => state.setZoom);
  const tier = useTier();
  const rf = useReactFlow<CanvasNode>();
  const initialized = useNodesInitialized();
  const frame = useRef<HTMLDivElement>(null);
  const entered = useRef(false);
  const fitsSeen = useRef(fitRequest);
  const loaded = useApp((state) => state.loaded);
  // "엔터티 추가" asks where the visible canvas's center is (FR-09).
  const bridge = useContext(CanvasBridgeContext);
  useEffect(() => {
    if (bridge === null) return;
    return bridge.serve(() => {
      const rect = frame.current?.getBoundingClientRect();
      return rf.screenToFlowPosition(
        rect === undefined
          ? { x: 0, y: 0 }
          : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
      );
    });
  }, [bridge, rf]);
  // The ends of viewport moves still running: React Flow may never settle
  // them once this flow is unmounted, and the canvas would never be idle.
  const pending = useRef(new Set<() => void>());
  useEffect(() => {
    const ends = pending.current;
    return () => {
      for (const end of [...ends]) end();
    };
  }, []);

  const placed = useMemo(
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
        // Only real entity boxes move (FR-11): ghosts and symbols stay put.
        draggable: editable && node.kind === 'entity',
        connectable: false,
        selectable: node.kind !== 'subtype',
        focusable: node.kind !== 'subtype',
      })),
    [view, names, editable],
  );

  // The box being dragged is drawn at its drag place, on screen only, and
  // the lines, ghosts and symbols are routed again around it each frame.
  const [drag, setDrag] = useState<Drag | null>(null);
  const tab = view.tab;
  const filter = useApp((state) => state.schemaFilter);
  const outside = useApp((state) => state.outside);
  const live = useMemo(() => {
    const model = loaded?.model;
    if (drag === null || model === undefined || tab === null) return view;
    const moved = { id: drag.id, x: Math.round(drag.x), y: Math.round(drag.y) };
    return buildView(model, { tab, names, level, filter, outside }, moved);
  }, [drag, loaded, view, tab, names, level, filter, outside]);
  const edges = useMemo(
    () => reuseEdges(view.edges, live.edges),
    [view.edges, live.edges],
  );

  // A chosen entity keeps what it is tied to bright and dims the rest.
  const selected = useApp((state) => state.selection?.entity ?? null);
  // The last chosen box stays above the others once let go, so one dropped
  // on another does not go under it (F12).
  const [raised, setRaised] = useState<string | null>(null);
  if (selected !== null && selected !== raised) setRaised(selected);
  const relationship = useApp((state) => state.relationship);
  const near = useMemo(
    () =>
      relationship === null
        ? neighbors(view.nodes, view.edges, selected)
        : lineEnds(view.edges, relationship),
    [view, selected, relationship],
  );
  const toned = useMemo(
    () =>
      near === null && raised === null
        ? placed
        : placed.map((node) => {
            if (node.id === raised) {
              return near === null || near.has(raised) || raised === selected
                ? { ...node, zIndex: 1 }
                : { ...node, zIndex: 1, className: 'dimmed' };
            }
            return near === null || near.has(node.id)
              ? node
              : { ...node, className: 'dimmed' };
          }),
    [placed, near, selected, raised],
  );
  const nodes = useMemo(
    () => withDrag(toned, drag, live.nodes),
    [toned, drag, live.nodes],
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
      // A drag's end comes as `dragging: false` and, unless it was aborted
      // (multi-touch, the node gone), a drop right after (onNodeDragStop).
      for (const change of changes.getByType('position')) {
        if (change.dragging === true && change.position !== undefined) {
          setDrag({ id: change.id, ...change.position });
        } else if (change.dragging === false) {
          setDrag(null);
        }
      }
    },
    [select],
  );

  // A drop gives one layout.placeNodes with the tab's grid pinned (FR-11,
  // decision 6). It runs inside the pointerup, so a write permission still
  // to be asked is asked in that user gesture; refused, the box goes back.
  const drop = useCallback(
    (dropped: Drag, start: { x: number; y: number }) => {
      setDrag(dropped);
      const place = dropPlace(start, dropped);
      const model = loaded?.model;
      const done = () =>
        setDrag((current) => (current === dropped ? null : current));
      if (place === null || model === undefined || view.tab === null) {
        done();
        return;
      }
      void execute(
        placeNodesCommand(model, view.tab, level, { [dropped.id]: place }),
      ).then(done, done);
    },
    [execute, loaded, view.tab, level],
  );
  const onNodeDragStop = useCallback<OnNodeDrag<CanvasNode>>(
    (_, node) => drop({ id: node.id, ...node.position }, node.data.node),
    [drop],
  );

  // Arrow keys move the focused box, or the chosen one (F12): on screen
  // while a key is down, then one command as a drop gives.
  const nudge = useRef<Drag | null>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = arrowStep(event);
    if (step === null || !editable) return;
    const target = event.target as Element;
    const focused = target.closest<HTMLElement>('.react-flow__node');
    if (focused === null && target !== frame.current) return;
    const id = focused?.dataset.id ?? selected;
    const box = view.nodes.find(
      (node) => node.id === id && node.kind === 'entity',
    );
    if (box === undefined) return;
    event.preventDefault();
    // A move still being applied is where the box is on screen.
    const shown = nudge.current ?? drag;
    const from = shown?.id === box.id ? shown : box;
    const next = { id: box.id, x: from.x + step.x, y: from.y + step.y };
    nudge.current = next;
    setDrag(next);
  };
  const endNudge = () => {
    const moved = nudge.current;
    if (moved === null) return;
    nudge.current = null;
    const box = view.nodes.find((node) => node.id === moved.id);
    if (box === undefined) setDrag(null);
    else drop(moved, box);
  };

  // A relationship drawn from the chosen box's knob (F11).
  const [connecting, setConnecting] = useState<Connecting | null>(null);
  const connect = useMemo<ConnectActions>(
    () => ({
      move: setConnecting,
      drop({ from, to, inside }) {
        const target = inside ? boxAt(view.nodes, to, from) : null;
        // Within the pointerup: a write permission to ask leaves before any await.
        if (target !== null) relate(store.getState(), from, target.id);
      },
    }),
    [view.nodes, store],
  );

  /** The line under a pointer on the pane, if one is near enough (F11). */
  const lineUnder = (event: { clientX: number; clientY: number }) =>
    lineAt(
      edges,
      rf.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
      LINE_REACH / rf.getZoom(),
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
    <div
      className="canvas"
      ref={frame}
      data-testid="canvas"
      data-tier={tier}
      // A press on the pane puts the focus here, so Delete reaches the
      // canvas there too (FR-10); Tab does not stop on it. A press on a
      // panel's body (the minimap) does as well: `shortcuts.ts` tells them
      // apart by the press.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onKeyUp={(event) => {
        if (event.key.startsWith('Arrow')) endNudge();
      }}
      onBlur={endNudge}
    >
      <ConnectContext value={connect}>
        <ReactFlow<CanvasNode>
          nodes={nodes}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeDragStop={onNodeDragStop}
          onPaneClick={(event) => {
            const line = lineUnder(event);
            if (line === null) select(null);
            else selectRelationship(line);
          }}
          onPaneMouseMove={(event) => {
            if (event.buttons !== 0) return;
            frame.current?.toggleAttribute(
              'data-over-line',
              lineUnder(event) !== null,
            );
          }}
          onMoveEnd={(_, viewport) => record(viewport)}
          onlyRenderVisibleElements
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          nodesDraggable={editable}
          // A press's jitter is a click, not a move that writes a layout.
          nodeDragThreshold={NODE_DRAG_THRESHOLD}
          nodesConnectable={false}
          autoPanOnNodeFocus={false}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          deleteKeyCode={null}
          zoomOnDoubleClick={false}
        >
          {/* The Design System's 16px dots of 1px radius; their color is
            the stylesheet's (--canvas-dot). */}
          <Background variant={BackgroundVariant.Dots} gap={20} size={2} />
          <RelationshipLayer edges={edges} near={near} />
          {connecting !== null && (
            <ConnectLine nodes={view.nodes} connecting={connecting} />
          )}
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
                node.type === 'subtype'
                  ? 'transparent'
                  : 'var(--erd-ghost-line)'
              }
            />
          </div>
        </ReactFlow>
      </ConnectContext>
    </div>
  );
}
