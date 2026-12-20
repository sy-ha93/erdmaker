import { Panel } from '@xyflow/react';
import { MinusIcon, PlusIcon } from '../icons';

/** The two zoom buttons in the canvas's upper right, so the keyboard can zoom too (FR-14). */
export function ZoomButtons({
  onZoomIn,
  onZoomOut,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
}) {
  return (
    <Panel position="top-right" className="zoom-buttons">
      <button
        type="button"
        className="zoom-button"
        data-testid="zoom-in"
        aria-label="확대"
        title="확대"
        onClick={onZoomIn}
      >
        <PlusIcon />
      </button>
      <button
        type="button"
        className="zoom-button"
        data-testid="zoom-out"
        aria-label="축소"
        title="축소"
        onClick={onZoomOut}
      >
        <MinusIcon />
      </button>
    </Panel>
  );
}
