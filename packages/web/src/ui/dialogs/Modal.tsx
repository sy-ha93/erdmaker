import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';

/** An open dialog: its box and how it takes the focus. */
interface Open {
  box: HTMLElement;
  level: number;
  focusIn(): void;
}

/** The open dialogs, in the order they opened: the last is on top. */
const stack: Open[] = [];

/** What the Tab key goes round in a dialog. */
const STOPS =
  'summary, button:not(:disabled), input:not([hidden]), select:not(:disabled), textarea, ul[tabindex]';

/** What can take the focus in the right panel (its first one is the fallback). */
const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';

/**
 * Where the focus goes when a dialog closes: where it was before it opened;
 * that gone, nowhere, or no longer taking the focus (disabled or hidden
 * since: `focus()` then does nothing), into the dialog under it, else the
 * canvas, else the right panel's first focusable, rather than the page's body.
 */
function closed(before: Element | null): void {
  if (
    before instanceof HTMLElement &&
    before.isConnected &&
    before !== document.body
  ) {
    before.focus();
    if (document.activeElement === before) return;
  }
  const under = stack[stack.length - 1];
  if (under !== undefined) {
    under.focusIn();
    return;
  }
  const canvas = document.querySelector<HTMLElement>('[data-testid="canvas"]');
  const fallback =
    canvas ??
    document
      .querySelector('[data-testid="right-panel"]')
      ?.querySelector<HTMLElement>(FOCUSABLE);
  fallback?.focus();
}

/**
 * A modal dialog (F10 appendix E.3): `role="dialog"` and `aria-modal`, so the
 * global shortcuts stand aside (`ui/shortcuts.ts`). The focus goes in at
 * `initial` (the box itself without one, where Enter chooses nothing), Tab
 * and Shift+Tab go round its buttons and inputs, focus moved out while it is open comes
 * back in, and it goes back where it was on close (`closed`).
 * Escape calls `onEscape`; without one it does nothing (a choice is needed).
 * Dialogs stack (a conflict over the delete dialog): only the topmost one
 * holds the focus; the ones under it never pull it while it is open.
 */
export function Modal({
  testId,
  title,
  initial,
  onEscape,
  wide = false,
  children,
}: {
  testId: string;
  title: ReactNode;
  initial?: RefObject<HTMLElement | null>;
  onEscape?: () => void;
  /** 720px instead of 480 (the DDL). */
  wide?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  // Over the one that holds the focus, wherever each stands in the page.
  const [level] = useState(() => (stack.at(-1)?.level ?? 0) + 1);

  useLayoutEffect(() => {
    const before = document.activeElement;
    const focusIn = () => (initial?.current ?? box.current)?.focus();
    const self: Open | null =
      box.current === null ? null : { box: box.current, level, focusIn };
    if (self !== null) stack.push(self);
    focusIn();
    // The focus stays in the topmost dialog while it is open (FR-16): should
    // anything move it out (a delayed focus elsewhere in the page, or into a
    // dialog under it), it comes back in. A dialog under another leaves the
    // focus to the one on top: no tug of war.
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (self === null || stack[stack.length - 1] !== self) return;
      if (target instanceof Node && self.box.contains(target)) return;
      focusIn();
    };
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      const at = self === null ? -1 : stack.indexOf(self);
      const onTop = at === stack.length - 1;
      if (at >= 0) stack.splice(at, 1);
      // One under another closing leaves the focus with the one on top.
      if (onTop) closed(before);
    };
    // Only on open: the focus is not pulled back in on a later render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const escapeRef = useRef(onEscape);
  useEffect(() => {
    escapeRef.current = onEscape;
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      escapeRef.current?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const stops = [
      ...(box.current?.querySelectorAll<HTMLElement>(STOPS) ?? []),
      // A group of radios is one stop, at the chosen one.
    ].filter(
      (stop) =>
        (stop.tabIndex >= 0 || stop.tagName === 'SUMMARY') &&
        // Folded away, but for what unfolds it.
        (stop.tagName === 'SUMMARY' ||
          stop.closest('details:not([open])') === null),
    );
    if (stops.length === 0) return;
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const last = stops.length - 1;
    let next: number;
    if (event.shiftKey) next = at <= 0 ? last : at - 1;
    else next = at === last ? 0 : at + 1;
    event.preventDefault();
    stops[next]!.focus();
  };

  return (
    <div
      className="dialog-backdrop"
      style={{ zIndex: 100 + level }}
      // A press on the backdrop, the title or the text keeps the focus where
      // it is in the dialog (none on the body); only its buttons take it.
      onMouseDown={(event) => {
        if (
          !(event.target instanceof Element) ||
          event.target.closest(`${STOPS}, label`) === null
        ) {
          event.preventDefault();
        }
      }}
    >
      <div
        ref={box}
        className={wide ? 'dialog card wide' : 'dialog card'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        // Should a press still move the focus (a touch), it lands here, inside.
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
