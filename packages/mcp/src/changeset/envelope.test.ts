import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { D6_TEXT } from '../../testing/files.js';
import { parseChangeset, serializeChangeset } from './envelope.js';
import type { Changeset } from './types.js';

const ID = 'c1';
const MODEL = 'shop';

/** A changeset that passes every check. */
const BASE = {
  version: 1,
  model: 'shop',
  createdAt: '2026-12-01T09:30:12Z',
  commands: [{ type: 'entity.delete', id: 'tag' }],
};

const parseText = (text: string) => parseChangeset(text, ID, MODEL);
const parse = (value: unknown) => parseText(JSON.stringify(value));
const refused = (message: string) => ({ ok: false, message });

/** Appendix D.6's changeset as a value. */
const D6_VALUE: Changeset = {
  version: 1,
  model: 'shop',
  title: '배송 엔터티 추가',
  createdAt: '2026-12-01T09:30:12Z',
  updatedAt: '2026-12-01T09:30:12Z',
  author: {
    tool: 'erdmaker-mcp',
    toolVersion: '0.0.0',
    client: 'claude-code',
    clientVersion: '2.1.333',
  },
  commands: [
    {
      type: 'entity.create',
      name: '배송',
      physical: { name: 'DELIVERY' },
      id: 'delivery',
    },
    {
      type: 'attribute.create',
      entity: 'delivery',
      name: '배송번호',
      domain: 'number',
      nullable: false,
      physical: { name: 'DLVR_NO' },
      id: 'dlvr_no',
    },
    {
      type: 'attribute.create',
      entity: 'delivery',
      name: '배송일시',
      domain: 'datetime',
      physical: { name: 'DLVR_DTM' },
      id: 'dlvr_dtm',
    },
    {
      type: 'key.create',
      entity: 'delivery',
      kind: 'primary',
      attributes: ['dlvr_no'],
      id: 'pk',
    },
    {
      type: 'relationship.create',
      kind: 'non-identifying',
      parent: 'order',
      child: 'delivery',
      verbPhrase: { parentToChild: '배송된다' },
      id: 'order_delivery',
    },
  ],
  generated: [
    {
      entity: 'delivery',
      attribute: 'ord_no',
      relationship: 'order_delivery',
      parentAttribute: 'ord_no',
    },
  ],
  generatedKeys: [],
};

const GENERATED_ITEM =
  'Changeset c1: generated[0] must be an object with entity, attribute, relationship and parentAttribute';
const GENERATED_KEYS_ITEM =
  'Changeset c1: generatedKeys[0] must be an object with entity, key and kind';
const GOOD_GENERATED = {
  entity: 'delivery',
  attribute: 'ord_no',
  relationship: 'order_delivery',
  parentAttribute: 'ord_no',
};

describe('변경안 봉투: 읽기와 검사의 차례 (FR-03, 부록 C.2)', () => {
  test('(1) text that is not JSON', () => {
    expect(parseText('{')).toEqual(refused('Changeset c1 is not JSON'));
    expect(parseText('')).toEqual(refused('Changeset c1 is not JSON'));
  });

  test.each([
    ['an array', '[]'],
    ['null', 'null'],
    ['a string', '"x"'],
    ['a number', '1'],
  ])('(2) JSON that is %s is not an object', (_, text) => {
    expect(parseText(text)).toEqual(refused('Changeset c1 is not an object'));
  });

  test.each([
    ['none', { model: 'shop' }],
    ['2', { ...BASE, version: 2 }],
    ['"1"', { ...BASE, version: '1' }],
    ['null', { ...BASE, version: null }],
  ])('(3) version %s', (shown, value) => {
    expect(parse(value)).toEqual(
      refused(`Changeset c1 has version ${shown}; this server reads version 1`),
    );
  });

  test('(3) the version comes before unknown keys', () => {
    expect(parse({ bogus: 1 })).toEqual(
      refused('Changeset c1 has version none; this server reads version 1'),
    );
  });

  test('(4) an unknown key comes before a missing key', () => {
    expect(parse({ version: 1, bogus: 1 })).toEqual(
      refused('Changeset c1: unknown key "bogus"'),
    );
  });

  test('(4) the first unknown key in the order of the file', () => {
    expect(parse({ ...BASE, zz: 1, aa: 2 })).toEqual(
      refused('Changeset c1: unknown key "zz"'),
    );
  });

  test('(4) __proto__ written in the file is an unknown key', () => {
    const text = JSON.stringify(BASE).replace('{', '{"__proto__":1,');
    expect(parseText(text)).toEqual(
      refused('Changeset c1: unknown key "__proto__"'),
    );
  });

  test('(4) missing keys in the order of the table', () => {
    expect(parse({ version: 1 })).toEqual(
      refused('Changeset c1: model is missing'),
    );
    expect(parse({ version: 1, model: 'shop', commands: [] })).toEqual(
      refused('Changeset c1: createdAt is missing'),
    );
    expect(parse({ ...BASE, commands: undefined })).toEqual(
      refused('Changeset c1: commands is missing'),
    );
  });

  test('(4) a key of the wrong kind before a later missing key', () => {
    expect(parse({ version: 1, model: 'shop', title: 3 })).toEqual(
      refused('Changeset c1: title must be a string'),
    );
  });

  test.each([
    ['model', 3, 'model must be a string'],
    ['title', null, 'title must be a string'],
    ['description', [], 'description must be a string'],
    ['createdAt', 20261201, 'createdAt must be a string'],
    ['updatedAt', true, 'updatedAt must be a string'],
    ['author', 'x', 'author must be an object'],
    ['author', [], 'author must be an object'],
    ['author', null, 'author must be an object'],
    ['commands', {}, 'commands must be a list of objects'],
    ['commands', [1], 'commands must be a list of objects'],
    ['commands', [[]], 'commands must be a list of objects'],
    ['commands', [null], 'commands must be a list of objects'],
    ['generated', {}, 'generated must be a list of objects'],
    ['generatedKeys', 'x', 'generatedKeys must be a list of objects'],
    ['ext', [], 'ext must be an object'],
    ['ext', 1, 'ext must be an object'],
  ])('(4) %s: %j', (key, value, message) => {
    expect(parse({ ...BASE, [key]: value })).toEqual(
      refused(`Changeset c1: ${message}`),
    );
  });

  test('(4) author: an unknown key inside, named author.<key>', () => {
    expect(parse({ ...BASE, author: { tool: 'x', bogus: 1 } })).toEqual(
      refused('Changeset c1: unknown key "author.bogus"'),
    );
  });

  test('(4) author: the unknown key comes before a key of the wrong kind', () => {
    expect(parse({ ...BASE, author: { tool: 3, bogus: 1 } })).toEqual(
      refused('Changeset c1: unknown key "author.bogus"'),
    );
  });

  test('(4) author: its four keys in the order of the table', () => {
    expect(
      parse({ ...BASE, author: { clientVersion: 1, client: 2, tool: 'x' } }),
    ).toEqual(refused('Changeset c1: author.client must be a string'));
    expect(parse({ ...BASE, author: { toolVersion: 1 } })).toEqual(
      refused('Changeset c1: author.toolVersion must be a string'),
    );
  });

  test('(4) author is looked into at its place in the table', () => {
    expect(
      parse({ ...BASE, commands: undefined, author: { tool: 3 } }),
    ).toEqual(refused('Changeset c1: author.tool must be a string'));
    expect(parse({ ...BASE, title: 3, author: { tool: 3 } })).toEqual(
      refused('Changeset c1: title must be a string'),
    );
  });

  test('(4) the items of generated come after every key of the table', () => {
    expect(parse({ ...BASE, generated: [1], ext: 3 })).toEqual(
      refused('Changeset c1: ext must be an object'),
    );
    expect(parse({ ...BASE, generated: [1], generatedKeys: 3 })).toEqual(
      refused('Changeset c1: generatedKeys must be a list of objects'),
    );
  });

  test.each([
    ['not an object', 1],
    ['a list', []],
    ['null', null],
    ['a missing key', { entity: 'a', attribute: 'b', relationship: 'c' }],
    ['a key that is not text', { ...GOOD_GENERATED, attribute: 1 }],
    ['an unknown key', { ...GOOD_GENERATED, kind: 'x' }],
  ])('(4) generated[0] that is %s', (_, item) => {
    expect(parse({ ...BASE, generated: [item] })).toEqual(
      refused(GENERATED_ITEM),
    );
  });

  test('(4) the first bad item of generated by its index', () => {
    expect(
      parse({ ...BASE, generated: [GOOD_GENERATED, GOOD_GENERATED, 1, 2] }),
    ).toEqual(
      refused(
        'Changeset c1: generated[2] must be an object with entity, attribute, relationship and parentAttribute',
      ),
    );
  });

  test.each([
    ['not an object', 'x'],
    ['a missing key', { entity: 'a', key: 'pk' }],
    ['a key that is not text', { entity: 'a', key: 'pk', kind: 1 }],
    ['an unknown key', { entity: 'a', key: 'pk', kind: 'primary', x: 'y' }],
  ])('(4) generatedKeys[0] that is %s', (_, item) => {
    expect(parse({ ...BASE, generatedKeys: [item] })).toEqual(
      refused(GENERATED_KEYS_ITEM),
    );
  });

  test('(4) expectedKeys: a list of a key and its attributes', () => {
    const item = {
      entity: 'order',
      key: 'pk',
      kind: 'primary',
      attributes: ['ord_no'],
    };
    expect(parse({ ...BASE, expectedKeys: [item] })).toMatchObject({
      ok: true,
    });
    for (const wrong of [
      { ...item, attributes: 'x' },
      { ...item, more: 1 },
    ]) {
      expect(parse({ ...BASE, expectedKeys: [item, wrong] })).toEqual(
        refused(
          'Changeset c1: expectedKeys[1] must be an object with entity, key, kind and attributes',
        ),
      );
    }
  });

  test('(4) generated is looked into before generatedKeys', () => {
    expect(parse({ ...BASE, generated: [1], generatedKeys: [1] })).toEqual(
      refused(GENERATED_ITEM),
    );
  });

  test('(5) a changeset for another model, last of all', () => {
    expect(parse({ ...BASE, model: 'other' })).toEqual(
      refused('Changeset c1 is for model "other", not "shop"'),
    );
    expect(parse({ ...BASE, model: 'other', generatedKeys: [1] })).toEqual(
      refused(GENERATED_KEYS_ITEM),
    );
  });
});

describe('변경안 봉투: 지나는 것', () => {
  test('commands: [] passes this check (the core refuses it when run)', () => {
    expect(parse({ ...BASE, commands: [] })).toEqual({
      ok: true,
      changeset: { ...BASE, commands: [] },
    });
  });

  test('createdAt and updatedAt are only looked at as text', () => {
    const value = { ...BASE, createdAt: 'yesterday', updatedAt: '' };
    expect(parse(value)).toEqual({ ok: true, changeset: value });
  });

  test('a file without generated and generatedKeys, the commands as written', () => {
    const value = {
      ...BASE,
      commands: [{ anything: [1, { deep: true }] }, { type: 'batch' }],
    };
    const parsed = parse(value);
    expect(parsed).toEqual({ ok: true, changeset: value });
    expect(parsed.ok && 'generated' in parsed.changeset).toBe(false);
  });

  test('the file of appendix D.6', () => {
    expect(parseText(D6_TEXT)).toEqual({ ok: true, changeset: D6_VALUE });
  });
});

describe('변경안 봉투: 쓰기 (FR-03)', () => {
  test('appendix D.6 to the byte', () => {
    const text = serializeChangeset(D6_VALUE);
    expect(text).toBe(D6_TEXT);
    expect(Buffer.byteLength(text, 'utf8')).toBe(1484);
  });

  test('the keys in the order of the table, whatever order they come in', () => {
    const entries = Object.entries(D6_VALUE).reverse();
    const shuffled = Object.fromEntries(entries) as unknown as Changeset;
    expect(serializeChangeset(shuffled)).toBe(D6_TEXT);
  });

  test('no absent optional key; generated and generatedKeys even when empty', () => {
    expect(
      serializeChangeset({
        version: 1,
        model: 'shop',
        createdAt: '2026-12-01T09:30:12Z',
        commands: [{ type: 'entity.delete', id: 'tag' }],
        generated: [],
        generatedKeys: [],
      }),
    ).toBe(
      [
        '{',
        '  "version": 1,',
        '  "model": "shop",',
        '  "createdAt": "2026-12-01T09:30:12Z",',
        '  "commands": [',
        '    {',
        '      "type": "entity.delete",',
        '      "id": "tag"',
        '    }',
        '  ],',
        '  "generated": [],',
        '  "generatedKeys": []',
        '}',
        '',
      ].join('\n'),
    );
  });

  test('the commands and ext with their keys in the order given', () => {
    expect(
      serializeChangeset({
        version: 1,
        model: 'm',
        description: 'd',
        createdAt: 't',
        commands: [{ name: 'n', type: 'entity.create', id: 'n' }],
        generated: [],
        generatedKeys: [],
        ext: { z: 1, a: { y: [true], b: null } },
      }),
    ).toBe(
      [
        '{',
        '  "version": 1,',
        '  "model": "m",',
        '  "description": "d",',
        '  "createdAt": "t",',
        '  "commands": [',
        '    {',
        '      "name": "n",',
        '      "type": "entity.create",',
        '      "id": "n"',
        '    }',
        '  ],',
        '  "generated": [],',
        '  "generatedKeys": [],',
        '  "ext": {',
        '    "z": 1,',
        '    "a": {',
        '      "y": [',
        '        true',
        '      ],',
        '      "b": null',
        '    }',
        '  }',
        '}',
        '',
      ].join('\n'),
    );
  });

  test('what is written reads back as the same changeset', () => {
    expect(parseText(serializeChangeset(D6_VALUE))).toEqual({
      ok: true,
      changeset: D6_VALUE,
    });
  });
});

describe('변경안 봉투: 리뷰 단계 0·1에서 정한 것', () => {
  test('unknown keys in Object.keys order: an integer-like key comes first (FR-03, spec edit pending)', () => {
    expect(
      parseText(
        '{"version":1,"model":"shop","createdAt":"x","commands":[],"zzz":1,"0":2}',
      ),
    ).toEqual(refused('Changeset c1: unknown key "0"'));
  });

  test('a text that starts with a BOM is not JSON (spec sentence pending)', () => {
    expect(
      parseText(
        '\ufeff{"version":1,"model":"shop","createdAt":"x","commands":[]}',
      ),
    ).toEqual(refused('Changeset c1 is not JSON'));
  });

  test('D6_TEXT is the D.6 block of the appendix, to the byte', () => {
    const appendix = readFileSync(
      new URL('../../../../docs/specs/mcp-server-appendix.md', import.meta.url),
      'utf8',
    );
    const open = '<!-- prettier-ignore -->\n```json\n';
    const start = appendix.indexOf(open);
    expect(start).toBeGreaterThan(0);
    const from = start + open.length;
    const block = appendix.slice(from, appendix.indexOf('```', from));
    expect(block).toBe(D6_TEXT);
    expect(Buffer.byteLength(block)).toBe(1484);
  });
});
