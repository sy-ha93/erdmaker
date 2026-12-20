import { useEffect, useState } from 'react';
import { useApp } from '../store-context';

/** A read shorter than this shows no "읽는 중" (FR-16, P-05). */
export const LOADING_DELAY = 200;

/**
 * "읽는 중" with the folder's name, once the read has taken 200 ms (FR-16).
 * The same for opening a folder and for switching models (P-05, P-42);
 * rendered only while a read is going on, so each read starts its own wait.
 */
export function Loading() {
  const folder = useApp((state) => state.folder?.name ?? '');
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LOADING_DELAY);
    return () => clearTimeout(timer);
  }, []);
  if (!late) return null;
  return (
    <div className="state-screen overlay" data-testid="screen-loading">
      <div className="card state-card">
        <p className="state-title">{folder} 읽는 중</p>
      </div>
    </div>
  );
}
