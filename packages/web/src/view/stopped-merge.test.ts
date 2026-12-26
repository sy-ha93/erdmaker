import {
  createEditor,
  createMemoryFileSystem,
  loadModel,
  readMergeVersions,
  serializeModel,
  type FolderMerge,
  type MergeSide,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example } from '../testing/example';
import {
  answerRest,
  mergeWith,
  undecided,
  type Answers,
  type Asked,
} from './stopped-merge';

const after = async (...commands: unknown[]) => {
  const { model } = await loadModel(createMemoryFileSystem(example()), '');
  const editor = createEditor(model);
  for (const command of commands) {
    expect(editor.execute(command)).toMatchObject({ ok: true });
  }
  const files: Record<string, string> = {};
  for (const { file, text } of serializeModel(editor.model)) files[file] = text;
  return createMemoryFileSystem(files);
};

const CASES: readonly (readonly [string, unknown, unknown])[] = [
  [
    'each deletes a member of one subtype',
    { type: 'entity.delete', id: 'corporate_customer' },
    { type: 'entity.delete', id: 'personal_customer' },
  ],
  [
    'one deletes the entity, the other its relationship',
    { type: 'entity.delete', id: 'tag' },
    { type: 'relationship.delete', id: 'product_tag_product' },
  ],
  [
    'one deletes the entity, the other renames its relationship',
    { type: 'entity.delete', id: 'category' },
    {
      type: 'relationship.update',
      id: 'category_classifies_product',
      set: { name: 'other' },
    },
  ],
];

type State = { given: Answers; asked: Asked };
const models = (folder: FolderMerge, options: object) =>
  JSON.stringify(folder.merge(options).results.map(({ model }) => model));

/** As the dialog keeps it. */
function shown(folder: FolderMerge, { given, asked }: State) {
  const { answers, merged } = mergeWith(folder, given, asked);
  const seen = new Map([
    ...asked,
    ...merged.conflicts.map((one) => [one.key, one] as const),
  ]);
  return { answers, merged, seen };
}

describe.each(CASES)('답 (merge-screen): %s', (_, ours, theirs) => {
  test.each([
    [ours, theirs],
    [theirs, ours],
  ])(
    'each answer is seen, and every way ends',
    async (mine, other) => {
      const read = await readMergeVersions({
        base: await after(),
        ours: await after(mine),
        theirs: await after(other),
      });
      const opened = await read.open();
      // The same answers come up on many ways.
      const known = new Map<string, ReturnType<FolderMerge['merge']>>();
      const folder: FolderMerge = {
        ...opened,
        merge: (options = {}) => {
          const name = JSON.stringify([
            [...(options.take ?? [])].sort(),
            options.prefer,
          ]);
          const result = known.get(name) ?? opened.merge(options);
          known.set(name, result);
          return result;
        },
      };
      const start: State = { given: new Map(), asked: new Map() };
      const walked = new Set<string>();
      const left: State[] = [start];
      while (left.length > 0) {
        const state = left.pop()!;
        const { answers, merged, seen } = shown(folder, state);
        const name = JSON.stringify([...answers].sort());
        if (walked.has(name)) continue;
        walked.add(name);
        // What is written is what the answers on the screen say.
        const told = merged.conflicts.flatMap(({ key, conflict }) =>
          conflict.taken ? [[key, conflict.taken] as const] : [],
        );
        // An answer about an entity may settle its relationship too.
        const all = new Map(told);
        for (const [key, side] of answers) expect(all.get(key)).toBe(side);
        expect(JSON.stringify(merged.results.map(({ model }) => model))).toBe(
          models(folder, { take: new Map(told) }),
        );
        for (const side of ['ours', 'theirs'] as const satisfies MergeSide[]) {
          for (const { key } of merged.conflicts) {
            left.push({ given: new Map(answers).set(key, side), asked: seen });
          }
          // The button is there while something is left.
          if (undecided(merged).length === 0) continue;
          const rest = answerRest(folder, answers, side);
          const done = shown(folder, {
            given: rest.answers,
            asked: new Map([...seen, ...rest.asked]),
          });
          expect(undecided(done.merged)).toEqual([]);
          expect(JSON.stringify(done.merged.results.map((r) => r.model))).toBe(
            models(folder, { take: answers, prefer: side }),
          );
        }
      }
      expect(walked.size).toBeGreaterThan(1);
    },
    30_000,
  );
});
