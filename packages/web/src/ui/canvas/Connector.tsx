import { useReactFlow, useViewportStore } from '@xyflow/react';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type PointerEvent,
} from 'react';
import type { Point } from '../../view/routes';
import { canEdit } from '../right/editable';
import { useApp } from '../store-context';

/** A relationship being drawn: from this entity to the pointer (F11), on screen only. */
export interface Connecting {
  from: string;
  to: Point;
  /** The pointer is over the canvas, not a panel that hides what is under it. */
  inside: boolean;
}

/** What the canvas does with the line being drawn; given by `Flow`. */
export interface ConnectActions {
  move(connecting: Connecting | null): void;
  /** Released at `connecting.to`; called within the pointerup. */
  drop(connecting: Connecting): void;
}

export const ConnectContext = createContext<ConnectActions | null>(null);

const scaleOf = (state: { transform: [number, number, number] }) =>
  1 / state.transform[2];

/**
 * The knob beside the chosen box (F11): dragged onto another box (or its
 * own) it draws a relationship, this entity the parent. It keeps its screen
 * size at any zoom. Mouse and touch only: the keyboard has "관계 추가" in
 * the right panel, so it is hidden from the accessibility tree.
 */
export function Connector({ entity }: { entity: string }) {
  const actions = useContext(ConnectContext);
  const editable = useApp(canEdit);
  const scale = useViewportStore(scaleOf);
  const { screenToFlowPosition } = useReactFlow();
  const drawing = useRef<number | null>(null);

  const cancel = () => {
    if (drawing.current === null) return;
    drawing.current = null;
    actions?.move(null);
  };
  const cancelRef = useRef(cancel);
  useEffect(() => {
    cancelRef.current = cancel;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancelRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // The box went, or was let go of, with the line half drawn.
      cancelRef.current();
    };
  }, []);

  if (actions === null || !editable) return null;
  const at = (event: PointerEvent): Connecting => {
    const { clientX: x, clientY: y } = event;
    const frame = event.currentTarget
      .closest('[data-testid="canvas"]')
      ?.getBoundingClientRect();
    return {
      from: entity,
      to: screenToFlowPosition({ x, y }),
      inside:
        frame !== undefined &&
        x >= frame.left &&
        x <= frame.right &&
        y >= frame.top &&
        y <= frame.bottom &&
        // The minimap and the buttons lie over boxes.
        !document.elementFromPoint(x, y)?.closest('.react-flow__panel'),
    };
  };
  return (
    <span
      className="connector nodrag nopan"
      data-testid={`connector-${entity}`}
      aria-hidden="true"
      title="끌어서 관계 그리기"
      style={{ transform: `translateY(-50%) scale(${scale})` }}
      onPointerDown={(event) => {
        if (event.button !== 0 || drawing.current !== null) return;
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        drawing.current = event.pointerId;
      }}
      onPointerMove={(event) => {
        if (drawing.current === event.pointerId) actions.move(at(event));
      }}
      onPointerUp={(event) => {
        if (drawing.current !== event.pointerId) return;
        const connecting = at(event);
        cancel();
        actions.drop(connecting);
      }}
      onPointerCancel={cancel}
      // The click after a drop would choose this box again over the new line.
      onClick={(event) => event.stopPropagation()}
    >
      <svg viewBox="0 0 24 24" width="24" height="24">
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12h8M13 9l3 3-3 3" />
      </svg>
    </span>
  );
}
