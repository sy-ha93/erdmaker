import type { ToolName } from '@erdmaker/mcp/toolbox';

const LABELS: Partial<Record<ToolName, string>> = {
  list_entities: '엔터티 목록 보기',
  get_entity: '엔터티 보기',
  search_model: '모델에서 찾기',
  get_subject_area: '주제영역 보기',
  lookup_term: '단어사전 찾기',
  create_entity: '엔터티 만들기',
  add_attribute: '속성 더하기',
  create_relationship: '관계 만들기',
  rename: '이름 바꾸기',
  update_entity: '엔터티 고치기',
  update_attribute: '속성 고치기',
  update_relationship: '관계 고치기',
  create_key: '키 만들기',
  update_key: '키 고치기',
  create_subject_area: '주제영역 만들기',
  update_subject_area: '주제영역 고치기',
  create_subtype: '서브타입 만들기',
  update_subtype: '서브타입 고치기',
  create_word: '단어 만들기',
  update_word: '단어 고치기',
  create_term: '용어 만들기',
  update_term: '용어 고치기',
  create_domain: '도메인 만들기',
  update_domain: '도메인 고치기',
  delete_object: '지우기',
  validate_model: '모델 검증',
  check_naming: '이름 검사',
  generate_ddl: 'DDL 만들기',
};

/** The fields that say what a call is about, the most telling first. */
const TELLING = ['name', 'id', 'query', 'entity', 'subjectArea', 'supertype'];

/** A tool call in one line: what it does and to what. */
export function toolLabel(name: string, input: unknown): string {
  const label =
    (Object.hasOwn(LABELS, name) ? LABELS[name as ToolName] : undefined) ??
    name;
  const fields = (input ?? {}) as Record<string, unknown>;
  if (name === 'create_relationship') {
    // What the model sent, before any check: not always a text.
    const text = (value: unknown) => (typeof value === 'string' ? value : '?');
    return `${label}: ${text(fields.parent)} → ${text(fields.child)}`;
  }
  const field = TELLING.find((key) => typeof fields[key] === 'string');
  if (field === undefined) return label;
  const owner =
    field !== 'entity' && typeof fields.entity === 'string'
      ? `${fields.entity}.`
      : '';
  return `${label}: ${owner}${String(fields[field])}`;
}
