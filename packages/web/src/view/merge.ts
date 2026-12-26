import type {
  DiffField,
  MergeItem,
  MergeNote,
  MergePlan,
} from '@erdmaker/core';
import { withNeeds } from '@erdmaker/core';

/** What the merge dialog says and chooses (`docs/specs/ddl-merge.md` FR-04). */

export const MERGE_KIND: Record<MergeItem['kind'], string> = {
  entity: '테이블',
  attribute: '컬럼',
  key: '키',
  relationship: '외래 키',
};

const FIELD: Readonly<Record<string, string>> = {
  'physical.name': '이름',
  'physical.schema': '스키마',
  type: '타입',
  notNull: 'NOT NULL',
  nullable: 'NULL 허용',
  default: '기본값',
  kind: '종류',
  columns: '컬럼',
  references: '참조',
  parentKey: '참조하는 키',
  identifying: '자식의 PK에 포함',
  onDelete: 'ON DELETE',
  onUpdate: 'ON UPDATE',
};

const VALUE: Readonly<Record<string, string>> = {
  true: '예',
  false: '아니오',
  primary: 'PK',
  alternate: '유니크',
  inversion: '인덱스',
};

/** The most characters of a value shown. */
const LIMIT = 120;

function valueText(field: string, value: DiffField['before']): string {
  if (value === undefined) return '없음';
  const text = String(value);
  if (typeof value === 'boolean' || field === 'kind' || field === 'parentKey') {
    return VALUE[text] ?? text;
  }
  const chars = [...text];
  return chars.length > LIMIT ? `${chars.slice(0, LIMIT).join('')}…` : text;
}

/** `타입: varchar(10) → varchar(20)`; of an added or removed thing the value alone. */
export function mergeFieldText(
  { change }: Pick<MergeItem, 'change'>,
  { field, before, after }: DiffField,
): string {
  const label = FIELD[field] ?? field;
  return change === 'modified'
    ? `${label}: ${valueText(field, before)} → ${valueText(field, after)}`
    : `${label}: ${valueText(field, change === 'added' ? after : before)}`;
}

/** Why an item is left for a person to choose, where a glance at it does not say. */
export function mergeCaution({
  detaches,
  loses,
  missingSchema,
  usedBy,
}: MergeItem): string[] {
  return [
    ...(loses === undefined
      ? []
      : [
          `고르면 논리 관계나 서브타입이 준 속성도 지워집니다: ${loses.join(', ')}`,
        ]),
    ...(usedBy === undefined
      ? []
      : [
          `논리 관계가 이 키를 가리켜, 그 관계를 먼저 고쳐야 합칠 수 있습니다: ${usedBy.join(', ')}`,
        ]),
    ...(detaches === undefined
      ? []
      : [`합치면 이 컬럼에서 도메인 "${detaches}"을(를) 뗍니다`]),
    ...(missingSchema === undefined
      ? []
      : [
          `model.yaml의 schemas에 "${missingSchema}"를 먼저 더해야 합칠 수 있습니다`,
        ]),
  ];
}

export const mergeNoteText = ({
  table,
  name,
  before,
  after,
}: MergeNote): string =>
  `${table}.${name}: 외래 키 컬럼의 타입이 다릅니다(모델 ${before ?? '없음'}, DDL ${after ?? '없음'}). 모델에서는 부모 컬럼의 타입을 따르므로 옮기지 않습니다`;

/** What a person said against the suggestion, by item id. */
export type Said = ReadonlyMap<string, boolean>;

/** The items taken: what was said, else what is suggested; with what they need. */
export function chosenItems(plan: MergePlan, said: Said): Set<string> {
  const taken = plan.items
    .filter(({ id, suggested }) => said.get(id) ?? suggested)
    .map(({ id }) => id);
  return withNeeds(plan, taken);
}

/**
 * `said` after a press on the item `id`: taken, what it needs is taken too;
 * left, what needs it is left too.
 */
export function pressed(
  plan: MergePlan,
  said: Said,
  id: string,
  take: boolean,
): Said {
  const next = new Map(said);
  if (take) {
    for (const one of withNeeds(plan, [id])) next.set(one, true);
    return next;
  }
  const left = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const item of plan.items) {
      if (left.has(item.id) || !item.needs.some((one) => left.has(one))) {
        continue;
      }
      left.add(item.id);
      grew = true;
    }
  }
  for (const one of left) next.set(one, false);
  return next;
}

/** The items by table, in the plan's order. */
export function byTable(
  plan: MergePlan,
): { table: string; items: MergeItem[] }[] {
  const out: { table: string; items: MergeItem[] }[] = [];
  for (const item of plan.items) {
    const last = out.at(-1);
    if (last?.table === item.table) last.items.push(item);
    else out.push({ table: item.table, items: [item] });
  }
  return out;
}
