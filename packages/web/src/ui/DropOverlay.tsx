/** Shown while files are dragged over the window (decision 10). */
export function DropOverlay() {
  return (
    <div className="drop-overlay" data-testid="drop-overlay">
      <div className="card drop-card">
        <p className="drop-title">폴더를 놓으면 엽니다</p>
      </div>
    </div>
  );
}
