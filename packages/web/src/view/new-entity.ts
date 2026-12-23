import { slugify, type Command, type ReadonlyModel } from '@erdmaker/core';
import { ALL_TAB } from '../state/tabs';
import { HEAD_HEIGHT, MIN_BOX_WIDTH } from './boxes';
import type { Point } from './routes';

/** The new entity form's texts (appendix C.1). */
export const NAME_REQUIRED = '논리명을 적어 주세요';
export const ENTITY_ID_ERROR = 'ID는 영문 소문자·숫자·_·-로 63자까지입니다';

/** The format's ID pattern (`common.schema.json`). */
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/;
const MAX_ID_LENGTH = 63;

/** How far a new box moves off a taken place, each way, and how often (FR-09). */
export const PLACE_STEP = 24;
const PLACE_TRIES = 50;

/** The text under the ID field, or `undefined` when the ID fits the pattern. */
export const entityIdError = (id: string): string | undefined =>
  ID_PATTERN.test(id) ? undefined : ENTITY_ID_ERROR;

/** `<stem>_<n>`, the stem cut (and its trailing `_` dropped) to fit 63 characters. */
function suffixed(stem: string, n: number): string {
  const suffix = `_${n}`;
  const room = MAX_ID_LENGTH - suffix.length;
  if (stem.length <= room) return `${stem}${suffix}`;
  return `${stem.slice(0, room).replace(/_+$/, '')}${suffix}`;
}

/**
 * The ID offered while the ID field is blank (decision 7, appendix C.1):
 * the slug of the physical name, else of the logical name, else `entity`;
 * when an entity has it, the first free `_2`, `_3`, ….
 */
export function suggestEntityId(
  model: ReadonlyModel,
  logical: string,
  physical: string,
): string {
  const base = slugify(physical) || slugify(logical) || 'entity';
  const taken = new Set(model.entities.map((item) => item.data.id));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const id = suffixed(base, n);
    if (!taken.has(id)) return id;
  }
}

/**
 * Where a new box goes (FR-09): the canvas center turned into flow
 * coordinates by `toFlow`, less half the box's width and its head's
 * height, rounded; moved 24 right and down while a box of the tab has
 * that top left (`taken`: layout nodes and grid places), 50 times at most.
 */
export function newEntityPlace(
  center: Point,
  toFlow: (point: Point) => Point,
  taken: Iterable<Point>,
): Point {
  const flow = toFlow(center);
  let x = Math.round(flow.x - MIN_BOX_WIDTH / 2);
  let y = Math.round(flow.y - HEAD_HEIGHT / 2);
  const places = new Set<string>();
  for (const place of taken) places.add(`${place.x},${place.y}`);
  for (
    let tries = 0;
    tries < PLACE_TRIES && places.has(`${x},${y}`);
    tries += 1
  ) {
    x += PLACE_STEP;
    y += PLACE_STEP;
  }
  return { x, y };
}

export interface NewEntity {
  id: string;
  name: string;
  /** Blank: no `physical`. */
  physicalName: string;
  /** The open tab: an area ID or `ALL_TAB`. */
  tab: string;
  place: Point;
  /** The tab's grid boxes at their places now (decision 6). */
  pinned: ReadonlyMap<string, Point>;
}

/**
 * The create command (decision 7, appendix C.1): one batch of
 * `entity.create` (in the tab's area) and `layout.placeNodes` of the new
 * box with the tab's grid boxes pinned.
 */
export function newEntityCommand(entity: NewEntity): Command {
  const area = entity.tab === ALL_TAB ? {} : { subjectArea: entity.tab };
  const nodes: Record<string, Point> = Object.fromEntries(entity.pinned);
  nodes[entity.id] = entity.place;
  return {
    type: 'batch',
    commands: [
      {
        type: 'entity.create',
        id: entity.id,
        name: entity.name,
        ...(entity.physicalName === ''
          ? {}
          : { physical: { name: entity.physicalName } }),
        ...area,
      },
      { type: 'layout.placeNodes', ...area, nodes },
    ],
  };
}
