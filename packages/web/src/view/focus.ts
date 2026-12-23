import type { ViewEdge } from './view';

/**
 * What stays bright when an entity is chosen: it, the entities a line ties
 * to it, and through a subtype symbol the supertype (from a member) or all
 * the members (from the supertype). `null` when nothing of it is tied or
 * drawn, so nothing is dimmed.
 */
export function neighbors(
  nodes: readonly { id: string }[],
  edges: readonly ViewEdge[],
  selected: string | null,
): ReadonlySet<string> | null {
  if (selected === null || !nodes.some((node) => node.id === selected)) {
    return null;
  }
  const near = new Set([selected]);
  const symbols = new Set<string>();
  const throughSymbols = new Set<string>();
  for (const { kind, parent, child } of edges) {
    if (parent !== selected && child !== selected) continue;
    near.add(parent);
    near.add(child);
    if (kind !== 'subtype') continue;
    // The supertype's line enters the symbol; a member's line leaves it.
    if (parent === selected) symbols.add(child);
    else throughSymbols.add(parent);
  }
  for (const { parent, child } of edges) {
    if (symbols.has(parent)) near.add(child);
    if (throughSymbols.has(child)) near.add(parent);
  }
  return near;
}

/** What stays bright when a relationship is chosen: its two ends (F11). */
export function lineEnds(
  edges: readonly ViewEdge[],
  relationship: string | null,
): ReadonlySet<string> | null {
  if (relationship === null) return null;
  const edge = edges.find(
    ({ id, kind }) => id === relationship && kind !== 'subtype',
  );
  return edge === undefined ? null : new Set([edge.parent, edge.child]);
}

/** Whether a line stays bright: one of the chosen entity's, or of its subtype. */
export const nearLine = (
  edge: ViewEdge,
  near: ReadonlySet<string>,
  selected: string,
): boolean =>
  near.has(edge.parent) &&
  near.has(edge.child) &&
  (edge.kind === 'subtype' ||
    edge.parent === selected ||
    edge.child === selected);
