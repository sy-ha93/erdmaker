import {
  createMemoryFileSystem,
  exportDocs,
  loadModel,
  validateModel,
  type Issue,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example } from '../testing/example';
import { issueText, problemText, templateText } from './issue-text';

/** The example with a file changed: its issues, as the screen says them. */
async function said(file: string, change: (text: string) => string) {
  const files = example();
  files[file] = change(files[file]!);
  const { model, issues } = await loadModel(createMemoryFileSystem(files), '');
  return [...issues, ...validateModel(model)].map(issueText);
}

describe('issueText', () => {
  test('a broken rule and a comment are in Korean alone', async () => {
    const broken = await said('entities/tag.yaml', (text) =>
      text.replace(/domain: .*/, 'domain: nowhere'),
    );
    expect(broken).toContainEqual({
      text: expect.stringContaining('도메인 ID가 없습니다: "nowhere"'),
    });
    const comment = await said(
      'entities/tag.yaml',
      (text) => `# mine\n${text}`,
    );
    expect(comment).toContainEqual({
      text: 'erdmaker가 이 파일을 다시 쓰면 YAML 주석이 없어집니다',
    });
  });

  test('a file that cannot be read keeps the parser’s words', async () => {
    const texts = await said('entities/tag.yaml', () => 'id: [');
    expect(texts[0]).toEqual({
      text: '파일의 문법이 틀려 읽지 못했습니다',
      detail: expect.any(String),
    });
  });

  test('a message no rule knows is told, not hidden', () => {
    const issue = { rule: 'R01', message: 'something new' } as Issue;
    expect(issueText(issue).detail).toBe('something new');
  });
});

test('problemText: an export’s problem by its code, the model’s by its rule', () => {
  expect(problemText({ code: 'no-type', message: 'a.b: no type' })).toEqual({
    text: '타입이 없습니다. 도메인이나 타입을 정하세요',
    detail: 'a.b: no type',
  });
  expect(
    problemText({ rule: 'R12', message: 'duplicate schema "s"' }).text,
  ).toBe('스키마가 겹칩니다: "s"');
});

test('templateText: the core’s own refusal of a file is translated', async () => {
  const { model } = await loadModel(createMemoryFileSystem(example()), '');
  const { problems } = exportDocs(model, {
    dialect: 'mysql',
    date: '2026-12-25',
    template: new Uint8Array([1, 2, 3]),
  });
  expect(problems.map(({ message }) => templateText(message))).toEqual([
    '.xlsx 파일이 아닙니다',
  ]);
  expect(templateText('there is no {{table.x}}')).toBe(
    '없는 이름입니다: {{table.x}}',
  );
});
