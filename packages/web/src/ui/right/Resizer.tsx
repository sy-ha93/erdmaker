import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { RIGHT_PANEL_MAX, RIGHT_PANEL_MIN } from '../../state/store';
import { useApp } from '../store-context';

/** One arrow key press moves the divider this far (FR-10). */
const STEP = 16;

/**
 * The divider on the right panel's left edge (FR-10, P-44): dragged, or
 * moved with the arrow keys (left widens the panel, right narrows it).
 */
export function Resizer() {
  const width = useApp((state) => state.rightPanelWidth);
  const setWidth = useApp((state) => state.setRightPanelWidth);
  const drag = useRef<{ x: number; width: number } | null>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const by =
      event.key === 'ArrowLeft' ? STEP : event.key === 'ArrowRight' ? -STEP : 0;
    if (by === 0) return;
    event.preventDefault();
    setWidth(width + by);
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (start !== null) setWidth(start.width + start.x - event.clientX);
  };
  const onPointerEnd = () => {
    drag.current = null;
  };

  return (
    <div
      className="right-panel-resizer"
      data-testid="right-panel-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="오른쪽 패널 너비"
      aria-valuemin={RIGHT_PANEL_MIN}
      aria-valuemax={RIGHT_PANEL_MAX}
      aria-valuenow={width}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    />
  );
}
