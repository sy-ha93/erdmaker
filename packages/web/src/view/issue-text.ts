import type { DbmlImportIssue, DdlIssueCode, Issue } from '@erdmaker/core';
import { brokenRuleText } from './refusal-text';

/** What a problem says on the screen. */
export interface IssueText {
  /** In Korean. */
  text: string;
  /** The core's own words, where `text` does not say all of them. */
  detail?: string;
}

/** A problem of the model's files in Korean; its rule says the rest. */
export function issueText({
  rule,
  message,
}: Pick<Issue, 'rule' | 'message'>): IssueText {
  const said = brokenRuleText(message);
  if (said !== undefined) return { text: said };
  // The YAML and JSON parsers' words.
  if (rule === 'syntax') {
    return { text: '파일의 문법이 틀려 읽지 못했습니다', detail: message };
  }
  return { text: '형식의 규칙에 맞지 않습니다', detail: message };
}

type Code = DdlIssueCode | DbmlImportIssue['code'];

/**
 * What each problem of an export or import is. Its message names the table
 * and the column in some eighty wordings, so it follows as it is. A code the
 * core adds does not compile until it is here.
 */
const CODES: Readonly<Record<Code, string>> = {
  // Export
  'invalid-model': '검증 오류가 있어 내보내지 않습니다',
  internal: '예기치 못한 오류입니다',
  'no-type': '타입이 없습니다. 도메인이나 타입을 정하세요',
  'unsupported-type': '이 DBMS로 나타낼 수 없는 타입입니다',
  'type-approximated': '가장 가까운 타입으로 바꿔 썼습니다',
  'type-parameter-ignored': '이 타입에 쓰지 않는 길이나 정밀도를 뺐습니다',
  'default-type': '기본값이 타입에 맞지 않습니다',
  'identity-on-foreign-key':
    '부모에게서 값을 받는 컬럼에 값을 만드는 타입이 있습니다',
  'nullable-primary-key': 'PK인데 NULL을 허용해 NOT NULL로 내보냈습니다',
  'physical-name-missing': '물리명이 없어 ID를 이름으로 썼습니다',
  'no-columns': '컬럼이 없는 테이블은 내보내지 않습니다',
  'duplicate-name': '이름이 겹칩니다',
  'ambiguous-schema': '기본 스키마에 따라 이름이 겹칠 수 있습니다',
  'identifier-too-long': '이름이 이 DBMS의 한도보다 깁니다',
  'identifier-not-allowed': '이 DBMS가 허용하지 않는 이름입니다',
  'comment-too-long': '논리명이 주석의 한도보다 깁니다',
  'unencodable-text': 'DDL에 쓸 수 없는 문자가 있습니다',
  'key-column': '키의 속성이 논리에만 있어 컬럼이 없습니다',
  'key-type': '이 DBMS가 인덱스로 만들지 못하는 타입입니다',
  'foreign-key-not-physical': '외래 키에 쓸 컬럼이나 키가 논리에만 있습니다',
  'foreign-key-type': '외래 키와 부모 컬럼의 타입이 다릅니다',
  'set-null-not-null': 'SET NULL인데 컬럼이 NOT NULL입니다',
  'unsupported-action': '이 DBMS에 없는 참조 동작입니다',
  'referential-action-limited': '참조 동작이 이 DBMS에서 제한됩니다',
  'referential-action-not-expressed': 'DDL로 나타낼 수 없는 참조 동작입니다',
  'many-to-many-unresolved': '다대다 관계를 풀 연결 엔터티가 없습니다',
  // Import
  'input-too-large': '파일이 너무 큽니다',
  'no-tables': '읽을 수 있는 테이블이 없습니다',
  'unparsed-statement': '읽지 못한 문장입니다',
  'unsupported-statement': '가져오지 않는 문장입니다',
  'unsupported-alter': '가져오지 않는 ALTER TABLE입니다',
  'constraint-ignored': '가져오지 않는 제약입니다',
  'option-ignored': '가져오지 않는 옵션입니다',
  'index-skipped': '가져오지 않는 인덱스입니다',
  'duplicate-table': '두 번 정의한 테이블입니다. 첫 정의를 씁니다',
  'duplicate-column': '두 번 정의한 컬럼입니다. 첫 정의를 씁니다',
  'duplicate-primary-key': 'PK가 이미 있어 이 PK는 가져오지 않습니다',
  'unknown-table': '앞에서 정의하지 않은 테이블입니다',
  'unknown-column': '테이블에 없는 컬럼입니다',
  'foreign-key-unknown-table': '외래 키가 가리키는 테이블이 없습니다',
  'foreign-key-no-key': '외래 키가 가리키는 키가 없습니다',
  'foreign-key-invalid': '외래 키의 컬럼이 맞지 않습니다',
  'foreign-key-not-representable': '모델로 나타낼 수 없는 외래 키입니다',
  'foreign-key-mixed-nullability':
    '외래 키에 NOT NULL인 컬럼과 아닌 컬럼이 섞여 있습니다',
  'auto-increment-removed':
    '외래 키 컬럼이라 값을 만드는 타입을 바꿔 가져왔습니다',
  'sequence-not-imported': '기본값이 쓰는 시퀀스는 가져오지 않습니다',
  'unparsed-dbml': '읽지 못한 부분입니다',
  'unsupported-dbml': '가져오지 않는 것입니다',
  'dialect-assumed': 'DBMS가 적혀 있지 않아 PostgreSQL로 읽었습니다',
  'enum-not-imported': 'enum은 가져오지 않습니다. 컬럼의 타입 이름만 남습니다',
};

/** Which of the three it is: none named, a logical one, one with a side not joined. */
const UNRESOLVED: readonly (readonly [RegExp, (part: string) => string])[] = [
  [
    /^a many-to-many relationship has no table of its own;/,
    () =>
      '다대다 관계를 풀 연결 엔터티가 없습니다. 연결 엔터티를 정하거나 범위를 논리로 하세요',
  ],
  [
    /^association entity "(.*)" is logical only$/s,
    (id) => `다대다 관계의 연결 엔터티 "${id}"가 논리에만 있습니다`,
  ],
  [
    /^association entity ".*" has no physical relationship from entity "(.*)"$/s,
    (id) =>
      `다대다 관계의 연결 엔터티로 오는 물리 관계가 없습니다: "${id}"에서 연결 엔터티로 관계를 만드세요`,
  ],
];

/** A problem of an export or import, or of the model that stops it; one with neither code nor rule is in Korean already. */
export function problemText(
  problem:
    | Pick<Issue, 'rule' | 'message'>
    | { code: Code; message: string }
    | { message: string },
): IssueText {
  if ('code' in problem) {
    if (problem.code === 'many-to-many-unresolved') {
      for (const [pattern, text] of UNRESOLVED) {
        const found = pattern.exec(problem.message);
        if (found) return { text: text(found[1] ?? '') };
      }
    }
    return { text: CODES[problem.code], detail: problem.message };
  }
  return 'rule' in problem ? issueText(problem) : { text: problem.message };
}

const TEMPLATE: readonly (readonly [RegExp, (part: string) => string])[] = [
  [/^the template is not an \.xlsx file$/, () => '.xlsx 파일이 아닙니다'],
  [
    /^the template is too large$/,
    () => '서식이 너무 큽니다. 압축을 푼 크기가 256MB까지입니다',
  ],
  [/^the sheet cannot be read$/, () => '시트를 읽지 못했습니다'],
  [/^there is no (\{\{.*\}\})$/s, (name) => `없는 이름입니다: ${name}`],
  [
    /^a row cannot hold both (.*)$/s,
    (names) =>
      `한 행에 함께 쓸 수 없는 목록입니다: ${names.replace(' and ', ', ')}`,
  ],
  [
    /^a (?:.*) formula cannot be moved; .*$/,
    () => '옮길 수 없는 수식입니다. 그 칸에 수식을 바로 적으세요',
  ],
  [
    /^the sheet would have more rows than Excel holds$/,
    () => '엑셀이 담을 수 있는 행보다 많습니다',
  ],
  [
    /^the template has no \{\{…\}\} to fill$/,
    () => '서식에 채울 {{…}}가 없습니다',
  ],
];

/** A workbook template's problem in Korean, or as it is where no rule knows it. */
export function templateText(message: string): string {
  for (const [pattern, text] of TEMPLATE) {
    const found = pattern.exec(message);
    if (found !== null) return text(found[1] ?? '');
  }
  return message;
}
