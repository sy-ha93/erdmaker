import type { LayoutData } from '../../model/types.js';
import { field as ownValue } from '../../validate/plain.js';
import {
  findLayout,
  findSubjectArea,
  type FoundLayout,
  type HandlerResult,
  layoutTarget,
  type Refusal,
} from '../find.js';
import type { LayoutPlaceNodesCommand, LayoutUpdateCommand } from '../types.js';
import { copyOwn, setOwn, type Working } from '../working.js';
import { applyUpdate, type Fields, type NestedKeys } from './update.js';

/** `display`: what `layout.update` changes key by key (F10 appendix A.2). */
const DISPLAY: NestedKeys = {
  field: 'display',
  keys: new Map([
    ['display.level', 'level'],
    ['display.names', 'names'],
  ]),
};

const validation = (message: string): Refusal => ({
  ok: false,
  code: 'validation',
  message,
});

/** Whether `value` is an object that is not an array. */
function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The layout a command names (F10 decision 2, appendix A.3): its subject
 * area first, when it names one, then the layout of that area, or of the
 * whole model.
 */
function targetOf(working: Working, area: string | undefined): FoundLayout {
  if (area !== undefined) {
    const found = findSubjectArea(working, area);
    if (!found.ok) return found;
  }
  return findLayout(working, area);
}

/**
 * Whether every own key of `record` (string or symbol, enumerable or not)
 * is an enumerable data property: the merge of `set.display` spreads the
 * display, which would run an accessor's getter or lose an accessor or a
 * non-enumerable key that the validator reads.
 */
function dataOnly(record: Fields): boolean {
  for (const key of Reflect.ownKeys(record)) {
    const descriptor = Reflect.getOwnPropertyDescriptor(record, key)!;
    if (!('value' in descriptor) || !descriptor.enumerable) return false;
  }
  return true;
}

const notEditable = (file: string, part: 'nodes' | 'display'): Refusal =>
  validation(
    `layout ${file} cannot be edited: its ${part === 'nodes' ? 'nodes are' : 'display is'} not an object`,
  );

/**
 * A new layout at the end of the list (F10 FR-01, FR-02):
 * `{ formatVersion, subjectArea?, display?, nodes }`, at the file
 * `newLayoutFile` gives; refused when that is inside a dictionary folder.
 */
function addLayout(
  working: Working,
  area: string | undefined,
  display: unknown,
  nodes: Fields,
): HandlerResult {
  const made = working.newLayoutFile(area);
  if (!made.ok) {
    return validation(
      `layout of ${layoutTarget(area)} cannot be created: ${made.file} is inside the dictionary folder ${made.folder}`,
    );
  }
  const data: Fields = { formatVersion: '0.1' };
  if (area !== undefined) data.subjectArea = area;
  if (display !== undefined) data.display = display;
  data.nodes = nodes;
  working.append('layouts', {
    file: made.file,
    data: data as unknown as LayoutData,
  });
  return { ok: true };
}

/**
 * `layout.placeNodes` (F10 FR-01): each node's `x` and `y`, its `width`,
 * `height` and `color` kept; a node the layout lacks is added as `{ x, y }`.
 * A node already there is not touched, so the same places change nothing.
 * Every changed node is a new object: the old one may be the start
 * model's. `resetEdges` drops the layout's `edges` with it (F12).
 */
export function placeNodes(
  command: LayoutPlaceNodesCommand,
  working: Working,
): HandlerResult {
  const found = targetOf(working, command.subjectArea);
  if (!found.ok) return found;
  const given = command.nodes;
  if (found.position === undefined) {
    const nodes: Fields = {};
    // work-ok: the nodes of one command
    for (const id of Object.keys(given)) {
      const { x, y } = given[id]!;
      nodes[id] = { x, y };
    }
    return addLayout(working, command.subjectArea, undefined, nodes);
  }
  const position = found.position;
  const item = working.item<LayoutData>('layouts', position);
  // Own data properties only, as the validator reads them: an accessor
  // runs no getter and counts as not an object.
  const now = ownValue(item.data, 'nodes');
  if (!isRecord(now)) return notEditable(item.file, 'nodes');
  let data: LayoutData | undefined;
  // work-ok: the nodes of one command
  for (const id of Object.keys(given)) {
    const { x, y } = given[id]!;
    const node = ownValue(now, id);
    // Object.is: -0 and 0 are different bytes in the file (F10 FR-01).
    if (
      isRecord(node) &&
      Object.is(ownValue(node, 'x'), x) &&
      Object.is(ownValue(node, 'y'), y)
    ) {
      continue;
    }
    data ??= working.own<LayoutData>('layouts', position);
    const made = isRecord(node) ? copyOwn(node) : {};
    setOwn(made, 'x', x);
    setOwn(made, 'y', y);
    setOwn(data.nodes, id, made);
  }
  if (command.resetEdges === true && Object.hasOwn(item.data, 'edges')) {
    data ??= working.own<LayoutData>('layouts', position);
    delete data.edges;
  }
  return { ok: true };
}

/**
 * Whether a display after a command is the one before it, by its own
 * string keys (enumerable or not) and values. Values compare with
 * `Object.is`, so a hand-made `NaN` is the same as itself and `-0` is not
 * `0`.
 */
function sameDisplay(
  had: boolean,
  was: unknown,
  has: boolean,
  now: unknown,
): boolean {
  if (had !== has) return false;
  if (!has) return true;
  if (!isRecord(was) || !isRecord(now)) return Object.is(was, now);
  // Every own string key, as `copyOwn` keeps and the validator reads them.
  const keys = Object.getOwnPropertyNames(now);
  if (keys.length !== Object.getOwnPropertyNames(was).length) return false;
  for (const key of keys) {
    if (
      !Object.hasOwn(was, key) ||
      !Object.is(ownValue(was, key), ownValue(now, key))
    ) {
      return false;
    }
  }
  return true;
}

/**
 * `layout.update` (F10 FR-01): `unset` first, then `set.display` key by
 * key; a display left with no key by the command goes. A command that
 * changes nothing owns and makes nothing, so a layout is made only when
 * it gives a display.
 */
export function updateLayout(
  command: LayoutUpdateCommand,
  working: Working,
): HandlerResult {
  const found = targetOf(working, command.subjectArea);
  if (!found.ok) return found;
  const position = found.position;
  const item =
    position === undefined
      ? undefined
      : working.item<LayoutData>('layouts', position);
  const had = item !== undefined && Object.hasOwn(item.data, 'display');
  // Own data properties only: an accessor display runs no getter and counts
  // as not an object; one with an accessor or a non-enumerable key cannot
  // take `set.display` either, as setting it would run or lose that key.
  const was = had ? ownValue(item.data, 'display') : undefined;
  if (
    item &&
    command.set?.display !== undefined &&
    had &&
    !(isRecord(was) && dataOnly(was))
  ) {
    return notEditable(item.file, 'display');
  }
  const fields: Fields = {};
  if (had) fields.display = isRecord(was) ? copyOwn(was) : was;
  applyUpdate(fields, command.set, command.unset, undefined, DISPLAY);
  const has = Object.hasOwn(fields, 'display');
  if (sameDisplay(had, was, has, fields.display)) return { ok: true };
  if (position === undefined) {
    return addLayout(working, command.subjectArea, fields.display, {});
  }
  const data = working.own<Fields>('layouts', position);
  if (has) setOwn(data, 'display', fields.display);
  else delete data.display;
  return { ok: true };
}
