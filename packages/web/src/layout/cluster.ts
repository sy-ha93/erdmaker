import type { Graph } from './graph';

/** The most boxes one group has: past it a layered drawing gets too tall to read. */
export const GROUP_SIZE = 20;

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface Groups {
  /** Tied boxes, in groups of at most `size`. */
  tied: string[][];
  /** The boxes with no tie. */
  alone: string[];
}

/**
 * Splits the boxes into groups with many ties inside and few between (F12):
 * from single boxes, the pairs of groups with the most ties for their
 * weight join, round after round, while the two are `size` boxes or fewer.
 * Same graph, same groups.
 */
export function groupBoxes(graph: Graph, size: number = GROUP_SIZE): Groups {
  const weight = new Map<string, number>();
  for (const { from, to } of graph.links) {
    weight.set(from, (weight.get(from) ?? 0) + 1);
    weight.set(to, (weight.get(to) ?? 0) + 1);
  }
  const ids = graph.boxes.map((box) => box.id).sort(byCodeUnits);
  const members = new Map(
    ids.filter((id) => weight.has(id)).map((id) => [id, [id]]),
  );
  const groupOf = new Map([...members.keys()].map((id) => [id, id]));

  for (;;) {
    const pairs = new Map<string, { a: string; b: string; ties: number }>();
    for (const { from, to } of graph.links) {
      const [a, b] = [groupOf.get(from)!, groupOf.get(to)!].sort(byCodeUnits);
      if (a === b) continue;
      const key = `${a}\u0000${b}`;
      const pair = pairs.get(key);
      if (pair === undefined) pairs.set(key, { a: a!, b: b!, ties: 1 });
      else pair.ties += 1;
    }
    const joinable = [...pairs.values()]
      .filter(
        ({ a, b }) => members.get(a)!.length + members.get(b)!.length <= size,
      )
      .map(({ a, b, ties }) => ({
        a,
        b,
        score: ties / (weight.get(a)! * weight.get(b)!),
      }))
      .sort(
        (p, q) =>
          q.score - p.score || byCodeUnits(p.a, q.a) || byCodeUnits(p.b, q.b),
      );
    if (joinable.length === 0) break;
    const joined = new Set<string>();
    // Only pairs about as strong as the round's best: a weak pair joined
    // early would split a knot that is about to form.
    const enough = joinable[0]!.score / 2;
    for (const { a, b, score } of joinable) {
      if (score < enough) break;
      if (joined.has(a) || joined.has(b)) continue;
      joined.add(a);
      joined.add(b);
      for (const id of members.get(b)!) groupOf.set(id, a);
      members.get(a)!.push(...members.get(b)!);
      members.delete(b);
      weight.set(a, weight.get(a)! + weight.get(b)!);
    }
  }
  return {
    tied: [...members.values()],
    alone: ids.filter((id) => !groupOf.has(id)),
  };
}
