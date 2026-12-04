/** Shown while files are dragged over the window (decision 10). */
export function DropOverlay() {
  return (
    <div className="drop-overlay" data-testid="drop-overlay">
      <p>폴더를 놓으면 엽니다</p>
    </div>
  );
}
