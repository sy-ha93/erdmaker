import type {
  FolderConflict,
  FolderMerge,
  FolderMergeResult,
  MergeConflict,
  MergeKind,
  MergeRefused,
  MergeSide,
} from '@erdmaker/core';
import type { StoppedKind } from '../fs/git';
import { DIFF_KIND_LABEL, FIELD_LABEL, valueText } from './compare';

export const STOPPED_LABEL: Record<StoppedKind, string> = {
  merge: '병합',
  rebase: '리베이스',
  'cherry-pick': '체리픽',
  revert: '되돌리기',
};

/** What the two sides are, as Git means them: in a rebase "ours" is the other branch. */
export const SIDE_LABEL: Record<StoppedKind, Record<MergeSide, string>> = {
  merge: { ours: '내 것', theirs: '상대 것' },
  rebase: { ours: '옮겨 갈 브랜치', theirs: '내 커밋' },
  'cherry-pick': { ours: '지금 브랜치', theirs: '가져올 커밋' },
  revert: { ours: '지금 브랜치', theirs: '되돌린 뒤' },
};

/** The commit of the other side, by its own name: reverting, it is what goes. */
export const COMMIT_LABEL: Record<StoppedKind, string> = {
  merge: '상대 것',
  rebase: '내 커밋',
  'cherry-pick': '가져올 커밋',
  revert: '되돌릴 커밋',
};

/** The version the two are compared with. */
export const BASE_LABEL: Record<StoppedKind, string> = {
  merge: '갈라지기 전',
  rebase: '내 커밋의 앞',
  'cherry-pick': '가져올 커밋의 앞',
  revert: '되돌릴 커밋',
};

/** What is left to do in Git once the files are written. */
export const NEXT_STEP: Record<StoppedKind, string> = {
  merge: 'git add로 올리고 git commit으로 병합을 끝내세요.',
  rebase: 'git add로 올리고 git rebase --continue로 이어 가세요.',
  'cherry-pick': 'git add로 올리고 git cherry-pick --continue로 이어 가세요.',
  revert: 'git add로 올리고 git revert --continue로 이어 가세요.',
};

const KIND_LABEL: Record<MergeKind, string> = {
  ...DIFF_KIND_LABEL,
  dictionary: '사전',
};
const PART_LABEL = { attribute: '속성', key: '키' } as const;

const MORE_FIELDS: Readonly<Record<string, string>> = {
  dictionaries: '사전 폴더 목록',
  parent: '부모',
  child: '자식',
  optional: '선택',
  'physical.types': 'DBMS 타입',
  default: '기본값',
  validValues: '허용값',
  aliases: '다른 이름',
  areaGroups: '주제영역 묶음',
  group: '묶음',
  targets: '대상 DBMS',
  schemas: '스키마 목록',
};

/** `타입`, `사전 폴더 목록 words`: each step of the field's path in words. */
export function mergeField(field: string): string {
  const label = (name: string) => FIELD_LABEL[name] ?? MORE_FIELDS[name];
  return field
    .split('/')
    .map((step) => {
      const whole = label(step);
      if (whole !== undefined) return whole;
      const at = step.indexOf(':');
      const list = at < 0 ? undefined : label(step.slice(0, at));
      return list === undefined ? step : `${list} ${step.slice(at + 1)}`;
    })
    .join(' · ');
}

const named = (name: string, id: string) =>
  name === '' || name === id ? id : `${name}(${id})`;

/** `엔터티 주문(order) · 속성 수량(qty) · 타입`. */
export function conflictTitle(one: MergeConflict): string {
  return [
    one.kind === 'model' || one.kind === 'dictionary'
      ? KIND_LABEL[one.kind]
      : `${KIND_LABEL[one.kind]} ${named(one.name, one.id)}`,
    ...(one.part
      ? [`${PART_LABEL[one.part.kind]} ${named(one.part.name, one.part.id)}`]
      : []),
    ...(one.field === undefined ? [] : [mergeField(one.field)]),
    ...(one.file === undefined ? [] : [one.file]),
  ].join(' · ');
}

function sideValue(one: MergeConflict, side: 'base' | MergeSide): string {
  const value = one[side];
  if (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.domain === 'string'
  ) {
    return `도메인 ${value.domain}`;
  }
  if (Array.isArray(value) && value.every((id) => typeof id === 'string')) {
    return value.length === 0 ? '비어 있음' : value.join(', ');
  }
  const last = one.field?.split('/').at(-1) ?? '';
  // In full: where two differ may be at the end.
  return valueText(value, last, Infinity);
}

/** What the version has, or did. */
export function sideText(one: MergeConflict, side: MergeSide): string {
  if (one.field !== undefined && !one.used) {
    const text = sideValue(one, side);
    // Two that look the same are told as they are written.
    return sideValue(one, side === 'ours' ? 'theirs' : 'ours') === text &&
      one[side] !== undefined
      ? JSON.stringify(one[side])
      : text;
  }
  if (one[side] === undefined) return '지움';
  return one.used ? '새로 씀' : '고침';
}

/** The value both started from; `undefined` where the question is not one of values. */
export const beforeText = (one: MergeConflict): string | undefined =>
  one.field === undefined || one.used ? undefined : sideValue(one, 'base');

export type Answers = ReadonlyMap<string, MergeSide>;

const byKey = (a: FolderConflict, b: FolderConflict) =>
  a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

/**
 * Merges with the answers whose question is there to be seen: an answer about
 * a whole, or another one, takes questions away, and theirs must not go on
 * unseen. One at a time, the last first: without one the other may be asked.
 * The questions are in the order of their keys, whatever is answered.
 */
export function mergeWith(
  folder: FolderMerge,
  given: Answers,
): { answers: Answers; merged: FolderMergeResult } {
  let answers = given;
  for (;;) {
    const merged = folder.merge({ take: answers });
    const shown = new Set(merged.conflicts.map(({ key }) => key));
    const unseen = [...answers.keys()].filter((key) => !shown.has(key)).pop();
    if (unseen === undefined) {
      const conflicts = [...merged.conflicts].sort(byKey);
      return { answers, merged: { ...merged, conflicts } };
    }
    const kept = new Map(answers);
    kept.delete(unseen);
    answers = kept;
  }
}

export const undecided = ({ conflicts }: FolderMergeResult): FolderConflict[] =>
  conflicts.filter(({ conflict }) => conflict.taken === undefined);

/** The answers with `side` for every question left, those that come up on the way too. */
export function answerRest(
  folder: FolderMerge,
  given: Answers,
  side: MergeSide,
): Answers {
  const { conflicts } = folder.merge({ take: given, prefer: side });
  return new Map([
    ...given,
    ...conflicts.map(
      ({ key, conflict }) => [key, conflict.taken ?? side] as const,
    ),
  ]);
}

/** Why the core refused, in words. */
export function refusedText({ code, details }: MergeRefused): string {
  const all = details.join(', ');
  switch (code) {
    case 'duplicate-id':
      return `한 버전에 id가 ${all}인 모델이 둘 있어 합칠 수 없습니다.`;
    case 'no-common':
      return '양쪽 버전에 다 있는 모델이 없습니다.';
    case 'model-moved':
      return `모델 ${details[0]}의 폴더가 한쪽은 ${details[1]}, 다른 쪽은 ${details[2]}입니다. 옮긴 폴더는 합치지 못합니다. 양쪽에서 같은 자리로 먼저 옮기세요.`;
    case 'unlisted':
      return `${all} 파일이 있지만 어느 모델도 목록에 적지 않은 버전이 있습니다. 그 파일은 직접 정리하세요.`;
    case 'unlike':
      return `공용 사전을 두 모델이 다르게 만들게 됩니다: ${all}. 그 파일은 직접 정리하세요.`;
    case 'moved-apart':
      return `같은 사전 항목을 양쪽이 서로 다른 모델의 사전으로 옮겼습니다: ${all}. 자리를 직접 정하세요.`;
  }
}
