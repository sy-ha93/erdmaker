import { slugify, type Command, type ReadonlyModel } from '@erdmaker/core';
import { ALL_TAB } from '../state/tabs';
import { HEAD_HEIGHT, MIN_BOX_WIDTH } from './boxes';
import type { Rect } from './ghosts';
import type { Point } from './routes';

/** The new entity form's texts (appendix C.1). */
export const NAME_REQUIRED = '논리명을 적어 주세요';
export const ENTITY_ID_ERROR = 'ID는 영문 소문자·숫자·_·-로 63자까지입니다';

/** The format's ID pattern (`common.schema.json`). */
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/;
const MAX_ID_LENGTH = 63;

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

/** The room looked for: a new box grows as it is given attributes. */
export const NEW_BOX = { width: 200, height: 160 } as const;
const GAP = 24;
const FIND_STEP = 40;
const FIND_RINGS = 60;

/**
 * Where a new box goes (FR-09, U-12): the canvas center turned into flow
 * coordinates by `toFlow`, less half the box's width and its head's
 * height, rounded; else the nearest place on a 40px mesh around it with
 * room off every box of the tab (`taken`: layout nodes and grid places).
 */
export function newEntityPlace(
  center: Point,
  toFlow: (point: Point) => Point,
  taken: readonly Rect[],
  /** Of its title, where that needs more than `NEW_BOX`. */
  titleWidth = 0,
): Point {
  const width = Math.max(NEW_BOX.width, titleWidth);
  const flow = toFlow(center);
  const x = Math.round(flow.x - MIN_BOX_WIDTH / 2);
  const y = Math.round(flow.y - HEAD_HEIGHT / 2);
  const free = (at: Point) =>
    taken.every(
      (box) =>
        at.x >= box.x + box.width + GAP ||
        at.x + width + GAP <= box.x ||
        at.y >= box.y + box.height + GAP ||
        at.y + NEW_BOX.height + GAP <= box.y,
    );
  for (let ring = 0; ring <= FIND_RINGS; ring += 1) {
    let best: { at: Point; far: number } | undefined;
    for (let i = -ring; i <= ring; i += 1) {
      for (const [dx, dy] of [
        [ring, i],
        [i, ring],
        [-ring, i],
        [i, -ring],
      ] as const) {
        const far = dx * dx + dy * dy;
        if (best !== undefined && best.far <= far) continue;
        const at = { x: x + dx * FIND_STEP, y: y + dy * FIND_STEP };
        if (free(at)) best = { at, far };
      }
    }
    if (best !== undefined) return best.at;
  }
  // No room near: right of everything.
  return { x: Math.max(...taken.map((box) => box.x + box.width)) + GAP, y };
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
