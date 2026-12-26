/**
 * The core's refusals in Korean. The core, the CLI and the MCP server share
 * one English wording (F03 appendix B, F04 to F10); only the screen says it
 * in Korean. A message no rule knows is given as it is, so a new wording in
 * the core is never hidden, only not translated.
 */

/** A quoted id or name, and the rest of a line. */
const Q = '"([^"]*)"';

const KINDS: Readonly<Record<string, string>> = {
  entity: '엔터티',
  attribute: '속성',
  key: '키',
  relationship: '관계',
  subtype: '서브타입',
  member: '서브타입 멤버',
  'subject area': '주제영역',
  word: '단어',
  term: '용어',
  domain: '도메인',
};
const KIND = `(${Object.keys(KINDS).join('|')})`;
const kind = (name: string): string => KINDS[name] ?? name;

const SIDES: Readonly<Record<string, string>> = {
  parent: '부모',
  child: '자식',
};

type Rule = readonly [pattern: RegExp, text: (...parts: string[]) => string];
const rule = (pattern: string, text: Rule[1]): Rule => [
  new RegExp(`^${pattern}$`, 'su'),
  text,
];

/** Why an id cannot be used (`ids.ts`). */
const ID_REASONS: readonly Rule[] = [
  rule(
    'it is a reserved file name on Windows',
    () => 'Windows가 파일 이름으로 쓰지 못하는 이름입니다',
  ),
  rule(
    '(.*) is inside the dictionary folder (.*)',
    (file, folder) => `파일 ${file}의 자리가 사전 폴더 ${folder} 안입니다`,
  ),
  rule('(.*) is already in use', (file) => `이미 있는 파일입니다: ${file}`),
  rule(
    'a file with another letter case was loaded: (.*)',
    (file) => `대소문자만 다른 파일이 있습니다: ${file}`,
  ),
];

/** What a suggested rolename and the count of the others add. */
const example = (name?: string, physical?: string): string =>
  name === undefined
    ? ''
    : `. 예: 논리명 "${name}"${physical === undefined ? '' : `, 물리명 "${physical}"`}`;
const others = (count?: string): string =>
  count === undefined ? '' : ` (그 밖에 ${count}건)`;
const MORE = '(?: \\(and (\\d+) more\\))?';

/** The messages without `commands[i]: ` and "The command would break the model: ". */
const RULES: readonly Rule[] = [
  // Targets (`find.ts`).
  rule(
    `${KIND} ${Q} does not exist in (entity|subtype) ${Q}`,
    (what, id, where, holder) =>
      `${kind(where!)} "${holder}"에 없는 ${kind(what!)}입니다: "${id}"`,
  ),
  rule(
    `${KIND} ${Q} does not exist`,
    (what, id) => `없는 ${kind(what!)}입니다: "${id}"`,
  ),
  rule(
    `${KIND} ${Q} is not unique in .*`,
    (what, id) => `ID가 겹쳐 하나를 고를 수 없는 ${kind(what!)}입니다: "${id}"`,
  ),
  rule(
    'layout of (?:the whole model|subject area "([^"]*)") is not unique in the model',
    (area) =>
      `배치 파일이 여럿이라 하나를 고를 수 없습니다: ${area === undefined ? '모델 전체' : `주제영역 "${area}"`}`,
  ),
  // Ids (`ids.ts`, `reconcile.ts`).
  rule(
    `${KIND} id ${Q} is already used in entity ${Q}`,
    (what, id, entity) =>
      `엔터티 "${entity}"에 이미 있는 ${kind(what!)} ID입니다: "${id}"`,
  ),
  rule(
    `${KIND} id ${Q} is already used`,
    (what, id) => `이미 있는 ${kind(what!)} ID입니다: "${id}"`,
  ),
  rule(
    `${KIND} id ${Q} cannot be used: (.*)`,
    (what, id, why) =>
      `쓸 수 없는 ${kind(what!)} ID입니다: "${id}". ${first(ID_REASONS, why!) ?? why}`,
  ),
  rule(
    `attribute ${Q} of entity ${Q} keeps its id: .*`,
    (id, entity) =>
      `엔터티 "${entity}"에 이미 있는 속성의 ID는 바꿀 수 없습니다: "${id}"`,
  ),
  // Migrated attributes (`handlers/attribute.ts`, `handlers/links.ts`).
  rule(
    `attribute ${Q} of entity ${Q} is migrated: .*`,
    (id, entity) =>
      `관계로 이주한 속성이라 타입과 범위를 고칠 수 없습니다. 부모의 속성이나 관계에서 고치세요: "${entity}.${id}"`,
  ),
  rule(
    `attribute ${Q} of entity ${Q} cannot be changed while relationship ${Q} is broken: .*`,
    (id, entity, link) =>
      `관계 "${link}"에 오류가 있어 속성을 고칠 수 없습니다. 관계를 먼저 고치거나 지우세요: "${entity}.${id}"`,
  ),
  rule(
    `attribute ${Q} of entity ${Q} is adopted twice by relationship ${Q}`,
    (id, entity, link) =>
      `관계 "${link}"가 속성 하나를 두 번 외래 키로 쓰려 합니다: "${entity}.${id}"`,
  ),
  rule(
    `attribute ${Q} of entity ${Q} is shared by relationships (.*): set (its names|the cardinality) .*`,
    (id, entity, links, what) =>
      `여러 관계(${links})가 함께 쓰는 속성입니다. ${what === 'its names' ? '이름은 관계의 롤네임으로' : 'NOT NULL은 관계의 필수 여부로'} 고치세요: "${entity}.${id}"`,
  ),
  rule(
    `attribute ${Q} of entity ${Q} has a stale origin ${Q} \\((.*)\\): .*`,
    (id, entity, link, from) =>
      `이주 출처가 맞지 않는 속성입니다. 관계 "${link}"(${from})를 다시 맞추거나 지우세요: "${entity}.${id}"`,
  ),
  rule(
    `attribute ${Q} of entity ${Q} comes from subtype member ${Q}, which takes no rolename`,
    (id, entity, member) =>
      `서브타입 멤버 "${member}"에서 온 속성은 이름을 바꿀 수 없습니다: "${entity}.${id}"`,
  ),
  rule(
    `attribute ${Q} of entity ${Q} is always NOT NULL: ${Q} is identifying`,
    (id, entity, link) =>
      `식별 관계 "${link}"에서 온 속성은 언제나 NOT NULL입니다: "${entity}.${id}"`,
  ),
  rule(
    `attribute ${Q} is not in the key that ${Q} migrates`,
    (id, link) => `관계 "${link}"의 부모 키에 없는 속성입니다: "${id}"`,
  ),
  rule(
    `attribute ${Q} migrates through ${Q} to more than one attribute of entity ${Q}`,
    (id, link, child) =>
      `관계 "${link}"에서 엔터티 "${child}"의 속성 여럿으로 이주한 속성입니다: "${id}"`,
  ),
  // Following the parents' keys (`sync/`).
  rule(
    `the key of entity ${Q} would migrate into itself`,
    (id) =>
      `식별 관계가 한 바퀴 돌아 키가 자기에게 이주하게 됩니다: 엔터티 "${id}"`,
  ),
  rule(
    `attribute ${Q} of entity ${Q} would get different values from ${Q} \\((.*)\\) and ${Q} \\((.*)\\): .*`,
    (id, entity, a, fromA, b, fromB) =>
      `두 관계 "${a}"(${fromA}), "${b}"(${fromB})에서 서로 다른 값을 받게 됩니다. 한쪽에 롤네임을 주세요: "${entity}.${id}"`,
  ),
  rule(
    `attribute ${Q} of entity ${Q} cannot follow ${Q} \\((.*)\\) because .*`,
    (id, entity, link, from) =>
      `다른 관계에 오류가 있어 관계 "${link}"(${from})의 변경을 따르지 못합니다. 그 다른 관계를 먼저 고치거나 지우세요: "${entity}.${id}"`,
  ),
  rule(
    `subtype member ${Q} cannot migrate ${Q} into entity ${Q}: attribute ${Q} is already named ${Q}; rename one of them${MORE}`,
    (_member, from, child, clash, name, more) =>
      `엔터티 "${child}"에 이름이 같은 속성이 있어 이주하지 못합니다. 둘 가운데 하나의 이름을 바꾸세요: "${from}", "${clash}"(${name})${others(more)}`,
  ),
  rule(
    `relationship ${Q} needs a rolename for ${Q}: a self-reference needs one${MORE}`,
    (link, from, more) =>
      `자기를 가리키는 관계 "${link}"에는 롤네임이 있어야 합니다: "${from}"${others(more)}`,
  ),
  rule(
    `relationship ${Q} needs a rolename for ${Q} in entity ${Q}: attribute ${Q} is already named ${Q}(?:; for example name ${Q}(?:, physical name ${Q})?)?${MORE}`,
    (link, from, child, clash, name, suggested, physical, more) =>
      `엔터티 "${child}"에 이름이 같은 속성이 있어 관계 "${link}"에 롤네임이 있어야 합니다: "${from}", "${clash}"(${name})${example(suggested, physical)}${others(more)}`,
  ),
  // The files (`handlers/dictionary.ts`, `handlers/layout.ts`).
  rule(
    `dictionary file ${Q} is not in the model`,
    (file) => `모델에 없는 사전 파일입니다: ${file}`,
  ),
  rule(
    'the model has no dictionary folder for a new dictionary file',
    () => '모델에 사전 폴더가 없어 새 사전 파일을 만들 수 없습니다',
  ),
  rule(
    `dictionary file ${Q} cannot be created: .*`,
    (file) =>
      `사전 폴더의 자리가 맞지 않아 사전 파일을 만들 수 없습니다: ${file}`,
  ),
  rule(
    `dictionary file ${Q} cannot be edited: .*`,
    (file) => `내용이 형식에 맞지 않아 사전 파일을 고칠 수 없습니다: ${file}`,
  ),
  rule(
    'layout (.*) cannot be edited: .*',
    (file) => `내용이 형식에 맞지 않아 배치 파일을 고칠 수 없습니다: ${file}`,
  ),
  rule(
    'layout of .* cannot be created: (.*) is inside the dictionary folder (.*)',
    (file, folder) =>
      `배치 파일 ${file}의 자리가 사전 폴더 ${folder} 안이라 만들 수 없습니다`,
  ),
  // A changeset's record (`mcp/src/changeset/record.ts`).
  rule(
    `Changeset .* was made when the key ${Q} was another: .*`,
    (key) =>
      `변경안을 만든 뒤에 키가 바뀌었습니다. 받으면 그 변경이 사라집니다: "${key}"`,
  ),
  rule(
    'Changeset .* no longer gives the same .*',
    () => '변경안을 만든 뒤에 모델이 바뀌어 같은 결과가 나오지 않습니다',
  ),
  // The editor itself, and the edit session (`state/edit.ts`).
  rule(
    'the model cannot be edited now',
    () => '지금은 모델을 고칠 수 없습니다',
  ),
  rule('no permission to write the folder', () => '폴더에 쓸 권한이 없습니다'),
  rule('Unexpected error: (.*)', (why) => `예기치 못한 오류: ${why}`),
  rule(
    'The editor is busy',
    () => '앞의 편집을 처리하고 있습니다. 다시 해 보세요',
  ),
  rule(
    'a batch cannot hold a batch',
    () => '묶음 안에 묶음을 넣을 수 없습니다',
  ),
  rule('unknown command type (.*)', (type) => `모르는 명령입니다: ${type}`),
  rule(
    'command type must be a string|command must be an object',
    () => '명령의 꼴이 맞지 않습니다',
  ),
  rule(
    'command (?:is nested|has) more than .*',
    () => '한 번에 고치기에는 너무 큽니다',
  ),
  rule('Cannot write (.*?): (.*)', (file, why) => {
    const said = valueText(why!);
    return `파일 ${file}에 쓸 수 없는 값입니다: ${said}`;
  }),
];

/** The validator's messages (R01 to R12), said after the file they are about. */
const ISSUES: readonly Rule[] = [
  rule(
    'duplicate (.*) id "([^"]*)"(?: \\(also in (.*)\\))?',
    (_what, id, file) =>
      `ID가 겹칩니다: "${id}"${file === undefined ? '' : ` (${file}에도 있습니다)`}`,
  ),
  rule('duplicate schema "([^"]*)"', (name) => `스키마가 겹칩니다: "${name}"`),
  rule(
    `attribute ${Q}: unknown (domain|term|relationship) ${Q}`,
    (id, what, target) =>
      `속성 "${id}"에 적힌 ${kind(what!)} ID가 없습니다: "${target}"`,
  ),
  rule(
    `attribute ${Q}: scope is wider than its entity's`,
    (id) => `속성의 범위가 엔터티의 범위보다 넓습니다: "${id}"`,
  ),
  rule(
    `attribute ${Q}: ${Q} does not have this entity as its child`,
    (id, link) =>
      `이 엔터티가 자식이 아닌 관계 "${link}"에서 온 속성이 있습니다: "${id}"`,
  ),
  rule(
    `attribute ${Q}: a many-to-many relationship migrates nothing`,
    (id) => `다대다 관계는 속성을 옮기지 않습니다: "${id}"`,
  ),
  rule(
    `attribute ${Q}: parent ${Q} has no attribute ${Q}`,
    (id, parent, from) =>
      `부모 "${parent}"에 없는 속성 "${from}"에서 왔습니다: "${id}"`,
  ),
  rule(
    `attribute ${Q}: type differs from (.*)`,
    (id, from) => `부모의 속성과 타입이 다릅니다: "${id}", 부모 ${from}`,
  ),
  rule(
    `attribute ${Q}: name differs from (.*) but rolenamed is not set`,
    (id, from) =>
      `롤네임이 아닌데 부모의 속성과 이름이 다릅니다: "${id}", 부모 ${from}`,
  ),
  rule(
    `attribute ${Q}: (.*) is not part of the key that ${Q} migrates`,
    (id, from, link) =>
      `관계 "${link}"의 부모 키에 없는 속성에서 왔습니다: "${id}", 부모 ${from}`,
  ),
  rule(
    `attribute ${Q}: a recursive relationship needs a rolename`,
    (id) => `자기를 가리키는 관계에는 롤네임이 있어야 합니다: "${id}"`,
  ),
  rule(
    `key ${Q}: unknown attribute ${Q}`,
    (key, id) => `키 "${key}"에 적힌 속성이 없습니다: "${id}"`,
  ),
  rule(
    `${Q}: unknown (parent|child) entity ${Q}`,
    (link, side, id) =>
      `관계 "${link}"의 ${SIDES[side!]} 엔터티가 없습니다: "${id}"`,
  ),
  rule(
    `${Q}: scope is wider than its (parent|child) entity's`,
    (link, side) =>
      `관계 "${link}"의 범위가 ${SIDES[side!]} 엔터티의 범위보다 넓습니다`,
  ),
  rule(
    `${Q}: parent ${Q} has no key ${Q} to migrate`,
    (link, parent, key) =>
      `부모 "${parent}"에 관계 "${link}"의 부모 키가 없습니다: "${key}"`,
  ),
  rule(
    `${Q}: parentKey ${Q} must be an alternate key of ${Q}`,
    (link, key, parent) =>
      `관계 "${link}"의 부모 키는 "${parent}"의 대체 키여야 합니다: "${key}"`,
  ),
  rule(
    `${Q}: parent ${Q} has no primary key to migrate`,
    (link, parent) =>
      `부모 "${parent}"에 PK가 없어 관계 "${link}"에서 이주할 것이 없습니다`,
  ),
  rule(
    `${Q}: (.*) must migrate to exactly one attribute of ${Q} \\(found (\\d+)\\)`,
    (link, from, child, found) =>
      `관계 "${link}"의 부모 속성마다 자식 "${child}"에 속성이 하나씩 있어야 합니다: ${from}(지금 ${found}개)`,
  ),
  rule(
    `${Q}: (.*) must be part of the child's primary key`,
    (link, id) =>
      `식별 관계 "${link}"에서 온 속성은 자식의 PK에 들어야 합니다: ${id}`,
  ),
  rule(
    `${Q}: non-identifying, but (.*) is the child's whole primary key`,
    (link, id) =>
      `비식별 관계 "${link}"에서 온 속성만으로 자식의 PK를 만들 수 없습니다: ${id}`,
  ),
  rule(
    `physical\\.schema ${Q} is not listed in model\\.yaml`,
    (name) => `model.yaml에 없는 스키마입니다: "${name}"`,
  ),
  rule(
    `table name ${Q} is already used by ${Q} in the same schema`,
    (name, by) =>
      `같은 스키마에 이미 있는 물리명입니다: "${name}"(엔터티 "${by}")`,
  ),
  rule(
    `term ${Q}: unknown (word|domain) ${Q}`,
    (term, what, id) =>
      `용어 "${term}"에 적힌 ${kind(what!)} ID가 없습니다: "${id}"`,
  ),
  rule(
    `member id ${Q} clashes with .*`,
    (id) => `다른 관계나 서브타입이 이미 쓰는 ID입니다: "${id}"`,
  ),
  rule('second layout for .*', () => '같은 탭의 배치 파일이 둘 이상입니다'),
  rule(
    `(node|edge) for unknown (entity|relationship) ${Q}`,
    (_part, what, id) => `배치에 적힌 ${kind(what!)} ID가 없습니다: "${id}"`,
  ),
  rule(
    `entity ${Q} is not in subject area ${Q}`,
    (id, area) => `주제영역 "${area}"에 없는 엔터티입니다: "${id}"`,
  ),
  rule(
    `supertype ${Q} has no attribute ${Q}`,
    (entity, id) => `슈퍼타입 "${entity}"에 없는 속성입니다: "${id}"`,
  ),
  rule(
    'model\\.yaml inside another model \\((.*)\\)',
    (file) => `다른 모델의 안에 있는 model.yaml입니다 (${file})`,
  ),
  rule(
    'YAML comments are not kept when erdmaker rewrites this file',
    () => 'erdmaker가 이 파일을 다시 쓰면 YAML 주석이 없어집니다',
  ),
  rule(
    'dictionaries entries must be relative paths',
    () => '사전 폴더는 상대 경로로 적어야 합니다',
  ),
  rule(
    'YAML (anchors|aliases) are not allowed',
    (what) =>
      `YAML의 ${what === 'anchors' ? '앵커(&)' : '별칭(*)'}는 쓸 수 없습니다`,
  ),
  rule(
    'YAML tag (.*) is not allowed',
    (tag) => `YAML 태그는 쓸 수 없습니다: ${tag}`,
  ),
  rule(
    'Map keys must be scalars',
    () => 'YAML의 키에 목록이나 매핑을 쓸 수 없습니다',
  ),
  rule('Map keys collide as "(.*)"', (key) => `YAML의 키가 겹칩니다: "${key}"`),
  rule(`unknown resolvedBy entity ${Q}`, (id) => `없는 엔터티입니다: "${id}"`),
  rule(`unknown area group ${Q}`, (id) => `없는 묶음입니다: "${id}"`),
  rule(
    `unknown (entity|subject area) ${Q}`,
    (what, id) => `없는 ${kind(what!)}입니다: "${id}"`,
  ),
];

/** The schemas' messages: `<JSON Pointer> <Ajv's words>`. */
const VALUES: readonly Rule[] = [
  rule(
    '(/\\S*) must NOT have fewer than 1 (?:characters|items)',
    (path) => `비울 수 없는 값입니다: ${path}`,
  ),
  rule(
    '(/\\S*) must NOT have duplicate items .*',
    (path) => `같은 것이 두 번 들어 있습니다: ${path}`,
  ),
  rule(
    '(/\\S*) (must .*|is nested .*|has .*)',
    (path, why) => `형식에 맞지 않는 값입니다: ${path} (${why})`,
  ),
];

/** The first rule's text for `message`, or `undefined`. */
function first(rules: readonly Rule[], message: string): string | undefined {
  for (const [pattern, text] of rules) {
    const found = pattern.exec(message);
    if (found !== null) return text(...found.slice(1));
  }
  return undefined;
}

/** An issue's message in Korean, or `undefined` where no rule knows it. */
export function brokenRuleText(message: string): string | undefined {
  return first(ISSUES, message) ?? first(VALUES, message);
}

/** A value's problem, as the core says it where no rule knows it. */
function valueText(message: string): string {
  return first(VALUES, message) ?? message;
}

const INDEX = /^commands\[(\d+)\]: /;
const BROKEN = 'The command would break the model: ';
/** `<file>: <message>` of an issue; a file's path holds no `: `. */
const IN_FILE = /^(\S.*?\.(?:ya?ml|json)): (.*)$/su;

/**
 * A core refusal's `message` in Korean. A sub-command's place in its batch
 * comes last, counted from 1; the file of a broken rule too.
 */
export function refusalText(message: string): string {
  const at = INDEX.exec(message);
  const tail = at === null ? '' : ` (명령 ${Number(at[1]) + 1})`;
  let rest = at === null ? message : message.slice(at[0].length);
  if (rest.startsWith(BROKEN)) rest = rest.slice(BROKEN.length);
  const plain = first(RULES, rest) ?? first(VALUES, rest);
  if (plain !== undefined) return `${plain}${tail}`;
  const issue = IN_FILE.exec(rest);
  if (issue !== null) {
    const said = brokenRuleText(issue[2]!);
    if (said !== undefined) return `${said} (${issue[1]})${tail}`;
  }
  return message;
}
