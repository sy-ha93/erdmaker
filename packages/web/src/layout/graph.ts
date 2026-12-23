import type { ReadonlyModel } from '@erdmaker/core';
import {
  boxRows,
  boxTitle,
  fitWidth,
  layoutHeight,
  layoutOf,
} from '../view/boxes';
import { SYMBOL_BELOW, SYMBOL_BOX_HEIGHT } from '../view/subtype';
import { tabEntities } from '../view/view';

/** A box to arrange, with the room it needs. */
export interface Box {
  id: string;
  width: number;
  height: number;
}

/** What an arrangement is made of; plain data, for the worker. */
export interface Graph {
  boxes: Box[];
  /** From parent (or supertype) to child (or member); no loops. */
  links: { from: string; to: string }[];
}

/** Where each box goes: its top left, whole numbers. */
export type Places = Record<string, { x: number; y: number }>;

/**
 * The tab's entities and their ties (F12): every one, also those the schema
 * filter or the names setting hides, each as large as it ever gets (all its
 * attributes, the wider of its two names), so no setting makes boxes overlap.
 * A supertype has room under it for its symbols.
 */
export function layoutGraph(model: ReadonlyModel, tab: string): Graph {
  const nodes = layoutOf(model, tab)?.nodes ?? {};
  const supertypes = new Set(model.subtypes.map((s) => s.data.supertype));
  const boxes = tabEntities(model, tab).map((entity): Box => {
    const { id } = entity;
    const own = Object.hasOwn(nodes, id) ? nodes[id]!.width : undefined;
    const fitted = (['logical', 'physical'] as const).map((names) =>
      fitWidth(
        boxTitle(entity, names),
        names === 'physical' ? entity.physical?.schema : undefined,
        boxRows(model, entity, names, 'attribute'),
      ),
    );
    const symbols = supertypes.has(id) ? SYMBOL_BELOW + SYMBOL_BOX_HEIGHT : 0;
    return {
      id,
      width: own ?? Math.max(...fitted),
      height: layoutHeight(entity, 'attribute') + symbols,
    };
  });
  const here = new Set(boxes.map((box) => box.id));
  const links: Graph['links'] = [];
  const link = (from: string, to: string) => {
    if (from !== to && here.has(from) && here.has(to)) links.push({ from, to });
  };
  for (const { data } of model.relationships) link(data.parent, data.child);
  for (const { data } of model.subtypes) {
    for (const member of data.members) link(data.supertype, member.entity);
  }
  return { boxes, links };
}
