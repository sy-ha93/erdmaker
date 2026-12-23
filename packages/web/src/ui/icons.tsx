import type { ReactNode } from 'react';

/**
 * Line icons in the Design System's form (Feather): 16px, stroke 2, round
 * ends, in the text color. Hidden from screen readers: the button that
 * holds one is named by its `aria-label`.
 */
function Icon({
  transform,
  children,
}: {
  /** The SVG `transform` of the whole icon (a mirror). */
  transform?: string;
  children: ReactNode;
}) {
  return (
    <svg
      className="icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      transform={transform}
    >
      {children}
    </svg>
  );
}

/** Feather's x: a close button. */
export function CloseIcon() {
  return (
    <Icon>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </Icon>
  );
}

/** Feather's chevrons-right (`mirrored`: chevrons-left): the right panel's close and open. */
export function ChevronsIcon({ mirrored = false }: { mirrored?: boolean }) {
  return (
    <Icon transform={mirrored ? 'scale(-1 1)' : undefined}>
      <polyline points="13 17 18 12 13 7" />
      <polyline points="6 17 11 12 6 7" />
    </Icon>
  );
}

/** Feather's code. */
export function CodeIcon() {
  return (
    <Icon>
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </Icon>
  );
}

/** Feather's folder. */
export function FolderIcon() {
  return (
    <Icon>
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </Icon>
  );
}

/** Feather's search. */
export function SearchIcon() {
  return (
    <Icon>
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </Icon>
  );
}

/** Feather's maximize: fit the view. */
export function FitIcon() {
  return (
    <Icon>
      <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
    </Icon>
  );
}

/** Feather's plus. */
export function PlusIcon() {
  return (
    <Icon>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </Icon>
  );
}

/** Feather's chevron-down: an open tree group. */
export function ChevronDownIcon() {
  return (
    <Icon>
      <polyline points="6 9 12 15 18 9" />
    </Icon>
  );
}

/** Feather's chevron-right: a folded tree group. */
export function ChevronRightIcon() {
  return (
    <Icon>
      <polyline points="9 18 15 12 9 6" />
    </Icon>
  );
}

/** Feather's arrow-up: move an attribute up. */
export function ArrowUpIcon() {
  return (
    <Icon>
      <line x1="12" y1="19" x2="12" y2="5" />
      <polyline points="5 12 12 5 19 12" />
    </Icon>
  );
}

/** Feather's arrow-down: move an attribute down. */
export function ArrowDownIcon() {
  return (
    <Icon>
      <line x1="12" y1="5" x2="12" y2="19" />
      <polyline points="19 12 12 19 5 12" />
    </Icon>
  );
}

/** Feather's minus. */
export function MinusIcon() {
  return (
    <Icon>
      <line x1="5" y1="12" x2="19" y2="12" />
    </Icon>
  );
}

/** Feather's rotate-ccw: the arrow of undo; mirrored for redo. */
export function TurnIcon({ mirrored }: { mirrored: boolean }) {
  return (
    <Icon transform={mirrored ? 'scale(-1 1)' : undefined}>
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </Icon>
  );
}
