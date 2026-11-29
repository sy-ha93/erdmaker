import { noteWork } from '../work.js';
import type { RelationshipStart, SubtypeStart, Working } from '../working.js';
import type { ReconcileStart } from './reconcile.js';

/**
 * The start facts of the reconciles of one phase (F04 FR-03 "시작 상태"):
 * the sub-command's start, read through the records the working state keeps
 * of what the sub-command changed (what it did not change is as it is now).
 * Nothing of the model is copied. A link is identifying at the start when
 * the model then had exactly one link of its id, and it was an identifying
 * relationship or a member. The phase changes entities only, so the link
 * records are those of the handler, and are read once, when first asked.
 */
export function phaseStart(working: Working): ReconcileStart {
  /** By id: whether each link of that id the sub-command changed was identifying then. */
  let changed: Map<string, boolean[]> | undefined;
  const changedLinks = (): Map<string, boolean[]> => {
    if (changed) return changed;
    const made = new Map<string, boolean[]>();
    const add = (id: unknown, identifying: boolean) => {
      if (typeof id !== 'string') return;
      const at = made.get(id);
      if (at) at.push(identifying);
      else made.set(id, [identifying]);
    };
    for (const [, start] of working.linkStarts('relationships')) {
      noteWork('reconcile', 1);
      if (start) {
        const relationship = start as RelationshipStart;
        add(relationship.id, relationship.kind === 'identifying');
      }
    }
    for (const [, start] of working.linkStarts('subtypes')) {
      noteWork('reconcile', 1);
      if (!start) continue;
      for (const member of (start as SubtypeStart).members) {
        noteWork('reconcile', 1);
        add(member.id, true);
      }
    }
    changed = made;
    return made;
  };
  return {
    originsAtStart: (entity, id) =>
      working.attributeFieldsAtStart(entity, id)?.migratedFrom,
    identifyingAtStart: (link) => {
      const relationships = working.linkStarts('relationships');
      const subtypes = working.linkStarts('subtypes');
      const then = changedLinks().get(link) ?? [];
      let count = then.length;
      let identifying = count === 1 && then[0]!;
      // The links of that id now that the sub-command did not change.
      for (const view of working.linksWithId(link)) {
        noteWork('reconcile', 1);
        const records = view.from === 'relationship' ? relationships : subtypes;
        if (records.has(view.position)) continue;
        count += 1;
        identifying = view.identifying;
      }
      return count === 1 && identifying;
    },
  };
}
