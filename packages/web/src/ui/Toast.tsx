import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Toast as ToastState } from '../state/edit';
import { CloseIcon } from './icons';
import { useApp } from './store-context';

/**
 * The refusal toast (F10 FR-16, appendix E.4), at the bottom centre of the
 * canvas region (`Shell` draws it there). Drawn only while there is one, so
 * the page keeps a single empty status region (the bands') when there is
 * none; a toast brings its own region, keyed by `seq` so the same message
 * refused again is read out again.
 */
export function Toast() {
  const toast = useApp((state) => state.toast);
  if (toast === null) return null;
  return <ToastCard key={toast.seq} toast={toast} />;
}

/** The canvas's corners that the toast keeps clear of (FR-13, FR-14). */
const CORNERS = '.react-flow__minimap, [data-testid="legend"]';
/** The gap between the toast and what it sits above, or the region's edge. */
const GAP = 16;
/** The toast's lowest place, the CSS's `bottom`. */
const LOWEST = 24;

/**
 * Lifts the toast above the legend and the minimap in the lower corners of
 * the region, as they are now and as they change (the legend folds), but
 * not out of the region. Corners drawn after the toast (the canvas of a
 * model or tab opened later) are found as they come. Returns the ref for
 * the toast.
 */
function useClearOfCorners() {
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = card.current;
    const region = element?.parentElement;
    if (!element || !region) return;
    const place = () => {
      const area = region.getBoundingClientRect();
      let lift = LOWEST;
      for (const corner of region.querySelectorAll(CORNERS)) {
        const rect = corner.getBoundingClientRect();
        if (rect.height > 0)
          lift = Math.max(lift, area.bottom - rect.top + GAP);
      }
      // A short canvas: it stays inside the region rather than above it.
      const highest = area.height - element.offsetHeight - GAP;
      element.style.bottom = `${Math.max(LOWEST, Math.min(lift, highest))}px`;
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(place);
    sizes.observe(region);
    // The corners watched now; the region's children change as the canvas
    // draws, so they are looked for again then.
    let watched: Element[] = [];
    const watchCorners = () => {
      const corners = [...region.querySelectorAll(CORNERS)];
      if (
        corners.length === watched.length &&
        corners.every((corner, k) => corner === watched[k])
      ) {
        return;
      }
      for (const corner of watched) sizes.unobserve(corner);
      for (const corner of corners) sizes.observe(corner);
      watched = corners;
      place();
    };
    watchCorners();
    const drawn =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(watchCorners);
    drawn?.observe(region, { childList: true, subtree: true });
    return () => {
      drawn?.disconnect();
      sizes.disconnect();
    };
  }, []);
  return card;
}

/**
 * Where the focus goes when the toast goes (closed, expired or replaced)
 * with the focus inside it (AC-25): back to what had it before the toast
 * came, if that is still in the page and takes it, else the canvas. Moved
 * before the toast leaves the page, so the focus never falls to the body.
 * With the focus elsewhere, it stays where it is.
 */
function useFocusBack(card: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const element = card.current;
    const before = document.activeElement;
    return () => {
      if (element === null || !element.contains(document.activeElement)) return;
      const canvas = element.parentElement?.querySelector(
        '[data-testid="canvas"]',
      );
      for (const target of [before, canvas]) {
        if (!(target instanceof HTMLElement)) continue;
        if (target === document.body || !target.isConnected) continue;
        if (element.contains(target)) continue;
        target.focus({ preventScroll: true });
        if (document.activeElement === target) return;
      }
    };
  }, [card]);
}

function ToastCard({ toast }: { toast: ToastState }) {
  const closeToast = useApp((state) => state.closeToast);
  const card = useClearOfCorners();
  useFocusBack(card);
  return (
    <div className="toast" data-testid="toast" role="status" ref={card}>
      <span className="toast-text">{toast.message}</span>
      <button
        type="button"
        className="toast-close"
        data-testid="toast-close"
        aria-label="닫기"
        onClick={() => closeToast()}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
