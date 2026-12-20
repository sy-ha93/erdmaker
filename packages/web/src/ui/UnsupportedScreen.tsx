/** The notice shown instead of the start screen where folders cannot be opened (FR-05, decision 11). */
export function UnsupportedScreen() {
  return (
    <main className="start-screen" data-testid="screen-unsupported">
      <div className="card start-card">
        <h1 className="start-title">erdmaker</h1>
        <p className="start-lead">
          폴더를 직접 여는 기능은 데스크톱 Chrome과 Edge(122 이상)에서만 됩니다
        </p>
        <p className="start-hint">
          이 브라우저에 폴더 접근 기능(File System Access API)이 없거나, 주소가
          보안 연결(HTTPS나 localhost)이 아닙니다.
        </p>
      </div>
    </main>
  );
}
