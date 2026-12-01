import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Served } from '../testing/connect.js';
import { applyDirect, filesWithout } from '../testing/direct.js';
import { exampleCopy, readAll, withFile } from '../testing/files.js';
import {
  changesetFile,
  changesetText,
  D4,
  D5,
  over,
} from '../testing/fixtures.js';

// FR-13 3: what a tool wrote is what the core gives for the commands the
// changeset holds (read just before the apply), applied by the core alone
// to another copy; and with auto-apply, call by call, for the `added` of
// each call. Turning inputs into commands is `commands.test.ts`'s.

type Json = Record<string, unknown>;
type Call = readonly [tool: string, input: Json];

const CHANGESETS = '.erdmaker/changesets/';

/** The edit paths of FR-13 3, as calls in order. */
const PATHS: readonly [name: string, calls: readonly Call[]][] = [
  [
    'the scenario (appendix D 4 and 5)',
    [
      ['create_entity', D4],
      ['create_relationship', D5],
    ],
  ],
  ['create_entity without attributes', [['create_entity', { name: '메모' }]]],
  [
    'create_entity with attributes, none of them primaryKey',
    [
      [
        'create_entity',
        {
          name: '메모',
          attributes: [
            { name: '메모번호', domain: 'number', nullable: false },
            { name: '메모내용', note: '자유 글' },
          ],
        },
      ],
    ],
  ],
  [
    'create_entity with attributes and primaryKey',
    [
      [
        'create_entity',
        {
          name: '메모',
          physical: { name: 'MEMO' },
          attributes: [
            {
              name: '메모번호',
              domain: 'number',
              nullable: false,
              primaryKey: true,
            },
            {
              name: '메모순번',
              domain: 'number',
              nullable: false,
              primaryKey: true,
            },
            { name: '메모내용' },
          ],
        },
      ],
    ],
  ],
  [
    'add_attribute without primaryKey',
    [['add_attribute', { entity: 'tag', name: '태그설명', before: 'tag_nm' }]],
  ],
  [
    'add_attribute with primaryKey on an entity with a primary key (key.update)',
    [
      [
        'add_attribute',
        {
          entity: 'tag',
          name: '태그순번',
          domain: 'number',
          nullable: false,
          primaryKey: true,
        },
      ],
    ],
  ],
  [
    'add_attribute with primaryKey on an entity without one (key.create)',
    [
      ['create_entity', { name: '무키', id: 'nopk' }],
      [
        'add_attribute',
        {
          entity: 'nopk',
          name: '번호',
          domain: 'number',
          nullable: false,
          primaryKey: true,
        },
      ],
    ],
  ],
  [
    'create_relationship',
    [
      [
        'create_relationship',
        {
          kind: 'identifying',
          parent: 'tag',
          child: 'order_item',
          verbPhrase: { parentToChild: '분류한다' },
        },
      ],
    ],
  ],
  [
    'rename of an entity',
    [
      [
        'rename',
        { kind: 'entity', id: 'tag', name: '꼬리표', physicalName: 'LABEL' },
      ],
    ],
  ],
  [
    'rename of an attribute',
    [
      [
        'rename',
        { kind: 'attribute', entity: 'tag', id: 'tag_nm', name: '태그명칭' },
      ],
    ],
  ],
  [
    'rename of a key',
    [
      [
        'rename',
        { kind: 'key', entity: 'tag', id: 'pk', physicalName: 'PK_TAG2' },
      ],
    ],
  ],
  [
    'rename of a relationship',
    [['rename', { kind: 'relationship', id: 'product_has_tag', name: '태깅' }]],
  ],
  [
    'rename of a subject area',
    [['rename', { kind: 'subjectArea', id: 'sales', name: '판매' }]],
  ],
];

/** A changeset by hand of commands no tool makes, without records. */
const HAND_ID = 'byhand';
const HAND_COMMANDS = [
  { type: 'entity.delete', id: 'tag' },
  { type: 'subjectArea.create', id: 'delivery', name: '배송' },
];

describe('AC-03 코어만 부르는 것: 같은 결과 (FR-13의 3)', () => {
  let open: Served[] = [];
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  /** Calls `calls` in turn; every result must be a success. */
  async function callAll(c: Served, calls: readonly Call[]) {
    const results: Json[] = [];
    for (const [tool, input] of calls) {
      const result = await c.call(tool, input);
      expect(result.isError, `${tool}: ${result.texts[0]}`).toBe(false);
      results.push(result.structuredContent as Json);
    }
    return results;
  }

  describe('AC-03 변경안을 적용한 것', () => {
    test.each(PATHS)(
      'AC-03 %s: the applied copy is the core’s, to the byte',
      async (_name, calls) => {
        const c = await serve(over(exampleCopy()));
        open.push(c);
        const results = await callAll(c, calls);
        const id = (results[0]!.changeset as { id: string }).id;
        const held = JSON.parse(await c.fs.readText(changesetFile(id))) as {
          commands: unknown[];
        };
        const applied = await c.call('apply_changeset', {});
        expect(applied.isError).toBe(false);
        expect(
          (await readAll(c.fs))[changesetFile(id)],
          'the changeset file is gone',
        ).toBeUndefined();
        expect(await filesWithout(c.fs, '.erdmaker/')).toEqual(
          await applyDirect(exampleCopy(), [held.commands]),
        );
      },
    );

    test('AC-03 a changeset by hand of commands no tool makes: the applied copy is the core’s', async () => {
      const text = changesetText({
        version: 1,
        model: 'shop',
        createdAt: '2026-12-01T09:30:12Z',
        commands: HAND_COMMANDS,
      });
      const files = withFile(exampleCopy(), changesetFile(HAND_ID), text);
      const c = await serve(over(files));
      open.push(c);
      const held = JSON.parse(await c.fs.readText(changesetFile(HAND_ID))) as {
        commands: unknown[];
      };
      expect(held.commands).toEqual(HAND_COMMANDS);
      const applied = await c.call('apply_changeset', { changeset: HAND_ID });
      expect(applied.isError).toBe(false);
      const direct = await applyDirect(exampleCopy(), [held.commands]);
      expect(Object.keys(direct)).not.toContain('entities/tag.yaml');
      expect(await filesWithout(c.fs, '.erdmaker/')).toEqual(direct);
    });
  });

  describe('AC-03 자동 적용: 호출마다', () => {
    test.each(PATHS)(
      'AC-03 %s: after each call the files are the core’s for that call’s added',
      async (_name, calls) => {
        const c = await serve(over(exampleCopy()), { autoApply: true });
        open.push(c);
        const lists: unknown[][] = [];
        for (const [tool, input] of calls) {
          const result = await c.call(tool, input);
          expect(result.isError, `${tool}: ${result.texts[0]}`).toBe(false);
          const done = result.structuredContent as Json & { added: unknown[] };
          expect(done.applied).toBe(true);
          lists.push(done.added);
          expect(await readAll(c.fs)).toEqual(
            await applyDirect(exampleCopy(), lists),
          );
        }
        expect(
          Object.keys(await readAll(c.fs)).some((path) =>
            path.startsWith(CHANGESETS),
          ),
        ).toBe(false);
      },
    );
  });
});
