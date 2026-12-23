// Writes docs/design/api-tables.md: the fields of every core command and MCP
// tool, read from the built schemas. Run after `pnpm build`:
//   node scripts/api-tables.mjs
import { writeFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { commandSchemas } from '../packages/core/dist/index.js';
import { DESCRIPTIONS } from '../packages/mcp/dist/tools/descriptions.js';
import { toolInputSchemas } from '../packages/mcp/dist/schemas/tools.js';

const text = (schema) => {
  if (schema === undefined || schema === true) return '값';
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((x) => JSON.stringify(x)).join(' / ');
  if (schema.$ref) return schema.$ref.split('/').pop();
  const either = schema.oneOf ?? schema.anyOf;
  if (either) return [...new Set(either.map(text))].join(' / ');
  if (schema.type === 'array') return `${text(schema.items)} 목록`;
  if (schema.type === 'object' && schema.properties) {
    const fields = Object.keys(schema.properties);
    return `{ ${fields.join(', ')} }`;
  }
  return [schema.type ?? '값'].flat().join(' / ');
};

const table = (schema, skip = []) => {
  const required = new Set(schema.required ?? []);
  const rows = Object.entries(schema.properties ?? {})
    .filter(([name]) => !skip.includes(name))
    .map(
      ([name, field]) =>
        `| \`${name}\` | ${required.has(name) ? '필수' : ''} | ${text(field).replaceAll('|', '\\|')} |`,
    );
  return rows.length === 0
    ? '필드 없음.'
    : ['| 필드 | 필수 | 값 |', '| --- | --- | --- |', ...rows].join('\n');
};

const ENVELOPE = ['model', 'changeset', 'newChangeset', 'title', 'description'];
const out = [
  '# API 필드 표 (생성물)',
  '',
  '`node scripts/api-tables.mjs`가 빌드된 스키마에서 만든다. 손으로 고치지 않는다. 동작 설명은 [api.md](./api.md)에 있다.',
  '',
  `## 1. 코어 명령 ${Object.keys(commandSchemas).length}종`,
  '',
  '명령은 `{ "type": "<종류>", ...필드 }`인 JSON이다. `set`은 바꿀 필드, `unset`은 지울 선택 필드다.',
  '',
];
for (const [type, schema] of Object.entries(commandSchemas)) {
  out.push(`### \`${type}\``, '', table(schema, ['type']), '');
}
const tools = toolInputSchemas();
out.push(
  `## 2. MCP 도구 ${Object.keys(tools).length}개`,
  '',
  '공통 봉투: `model`(모델이 여럿일 때 폴더), `changeset`(변경안 ID). 편집 도구는 `newChangeset`, `title`, `description`도 받는다. 아래 표에서는 뺐다. 따옴표 글은 서버가 에이전트에게 주는 설명 그대로다.',
  '',
);
for (const [name, schema] of Object.entries(tools)) {
  const edit = 'newChangeset' in schema.properties;
  const skip = edit ? ENVELOPE : ENVELOPE.slice(0, 2);
  out.push(
    `### \`${name}\``,
    '',
    `> ${DESCRIPTIONS[name]}`,
    '',
    table(schema, skip),
    '',
  );
}
await writeFile(
  new URL('../docs/design/api-tables.md', import.meta.url),
  `${out.join('\n').trimEnd()}\n`,
);
