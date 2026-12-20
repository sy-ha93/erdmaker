/**
 * The cells with a draft now (F10 FR-04 "편집 중인 칸"), each by how it
 * drops its text as Escape does. The top bar's undo and redo drop them
 * instead of undoing (FR-08).
 */
const drops = new Set<() => void>();

/** A cell holds a draft; the returned function lets it go. */
export function holdDraft(drop: () => void): () => void {
  drops.add(drop);
  return () => {
    drops.delete(drop);
  };
}

/** Drops every draft held, as Escape; whether there was one. */
export function dropDrafts(): boolean {
  const held = [...drops];
  for (const drop of held) drop();
  return held.length > 0;
}
