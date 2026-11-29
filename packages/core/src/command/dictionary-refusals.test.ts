import { describe, expect, test } from 'vitest';
import type { Model } from '../model/types.js';
import {
  dictionaryItem,
  dictionaryModel,
  manifestNaming,
} from '../testing/dictionary-models.js';
import { openModel, refused } from '../testing/dictionary-scenario.js';
import { entityItem, exampleModel } from '../testing/editing.js';
import type { RejectionCode } from './types.js';

const BROKEN = 'The command would break the model: ';

/** A row of F05 appendix B met by a real command. */
interface Row {
  /** The row: its code and case, as appendix B names it. */
  row: string;
  model: () => Model | Promise<Model>;
  command: Record<string, unknown>;
  code: RejectionCode;
  message: string;
}

const words = (file = 'dictionary/a.yaml') =>
  dictionaryItem(file, {
    words: [{ id: 'cust', name: '고객', abbreviation: 'CUST' }],
    terms: [{ id: 'cust_no', name: '고객번호', words: ['cust'] }],
    domains: [{ id: 'number', name: '번호', type: { base: 'integer' } }],
  });

/** Two dictionary files with the same word, term and domain ids (R01). */
const twice = () =>
  dictionaryModel([words('dictionary/a.yaml'), words('dictionary/b.yaml')]);

/** Every row of appendix B's command refusals, each met by a real command. */
const ROWS: readonly Row[] = [
  {
    row: 'not-found: the target word',
    model: () => dictionaryModel([words()]),
    command: { type: 'word.update', id: 'nope', set: { definition: 'x' } },
    code: 'not-found',
    message: 'word "nope" does not exist',
  },
  {
    row: 'not-found: the target term',
    model: () => dictionaryModel([words()]),
    command: { type: 'term.delete', id: 'nope' },
    code: 'not-found',
    message: 'term "nope" does not exist',
  },
  {
    row: 'not-found: the target domain',
    model: () => dictionaryModel([words()]),
    command: { type: 'domain.update', id: 'nope', unset: ['definition'] },
    code: 'not-found',
    message: 'domain "nope" does not exist',
  },
  {
    row: 'ambiguous-target: word',
    model: twice,
    command: { type: 'word.delete', id: 'cust' },
    code: 'ambiguous-target',
    message: 'word "cust" is not unique in the dictionary',
  },
  {
    row: 'ambiguous-target: term',
    model: twice,
    command: { type: 'term.update', id: 'cust_no', set: { definition: 'x' } },
    code: 'ambiguous-target',
    message: 'term "cust_no" is not unique in the dictionary',
  },
  {
    row: 'ambiguous-target: domain',
    model: twice,
    command: { type: 'domain.delete', id: 'number' },
    code: 'ambiguous-target',
    message: 'domain "number" is not unique in the dictionary',
  },
  {
    row: 'not-found: the file of a create',
    model: () => dictionaryModel([words()]),
    command: { type: 'word.create', name: '가', file: 'dictionary/nope.yaml' },
    code: 'not-found',
    message: 'dictionary file "dictionary/nope.yaml" is not in the model',
  },
  {
    row: 'not-found: no folder for a new dictionary file',
    model: () => dictionaryModel([], { manifest: manifestNaming([]) }),
    command: { type: 'term.create', name: '가' },
    code: 'not-found',
    message: 'the model has no dictionary folder for a new dictionary file',
  },
  {
    row: 'id-taken: word',
    model: () => dictionaryModel([words()]),
    command: { type: 'word.create', id: 'cust', name: '가' },
    code: 'id-taken',
    message: 'word id "cust" is already used',
  },
  {
    row: 'id-taken: term',
    model: () => dictionaryModel([words()]),
    command: { type: 'term.create', id: 'cust_no', name: '가' },
    code: 'id-taken',
    message: 'term id "cust_no" is already used',
  },
  {
    row: 'id-taken: domain',
    model: () => dictionaryModel([words()]),
    command: {
      type: 'domain.create',
      id: 'number',
      name: '가',
      dataType: { base: 'integer' },
    },
    code: 'id-taken',
    message: 'domain id "number" is already used',
  },
  {
    row: 'validation: a malformed dictionary item',
    model: () =>
      dictionaryModel([dictionaryItem('dictionary/a.yaml', { words: 3 })]),
    command: { type: 'word.create', name: '가' },
    code: 'validation',
    message: `${BROKEN}dictionary file "dictionary/a.yaml" cannot be edited: its data is malformed`,
  },
  {
    row: 'validation: a dictionary item whose data is not an object',
    model: () => dictionaryModel([dictionaryItem('dictionary/a.yaml', 3)]),
    command: { type: 'term.create', name: '가' },
    code: 'validation',
    message: `${BROKEN}dictionary file "dictionary/a.yaml" cannot be edited: its data is malformed`,
  },
  {
    row: 'validation: a new file inside a folder of another kind',
    model: () => dictionaryModel([], { manifest: manifestNaming(['layouts']) }),
    command: {
      type: 'domain.create',
      name: '가',
      dataType: { base: 'integer' },
    },
    code: 'validation',
    message: `${BROKEN}dictionary file "layouts/standard.yaml" cannot be created: it is inside the folder layouts, whose files are read as another kind`,
  },
  {
    row: 'validation: a dictionary folder holding the model folder',
    model: () => dictionaryModel([], { manifest: manifestNaming(['.']) }),
    command: { type: 'word.create', name: '가' },
    code: 'validation',
    message: `${BROKEN}dictionary file "standard.yaml" cannot be created: the dictionary folder . holds the model folder`,
  },
];

/**
 * A first sub-command that succeeds on every model of the rows and leaves
 * the dictionaries alone: it writes no new file, so no dictionary folder
 * (`.` holds every path) refuses it.
 */
const FIRST = { type: 'entity.update', id: 'e', set: { definition: 'd' } };

/** The model with the entity `FIRST` changes. */
const withEntity = (model: Model): Model => ({
  ...model,
  entities: [...model.entities, entityItem('e')],
});

describe('거부 문구: 사전', () => {
  test.each(ROWS.map((row) => [row.row, row] as const))(
    '%s: alone, and second in a batch with its index and prefix',
    async (_name, row) => {
      const alone = openModel(await row.model());
      const result = refused(alone, row.command, row.code, row.message);
      expect(result.issues).toEqual([]);
      expect('index' in result).toBe(false);

      const inBatch = openModel(withEntity(await row.model()));
      const second = refused(
        inBatch,
        { type: 'batch', commands: [FIRST, row.command] },
        row.code,
        `commands[1]: ${row.message}`,
      );
      expect(second.index).toBe(1);
      expect(second.issues).toEqual([]);
    },
  );

  test('the end check refuses with the F03 message and no index, also in a batch', async () => {
    const session = openModel(await exampleModel());
    const command = { type: 'term.create', name: '가', words: ['gone'] };
    const alone = refused(
      session,
      command,
      'validation',
      `${BROKEN}dictionary/standard.yaml: term "ga": unknown word "gone"`,
    );
    expect(alone.issues).toHaveLength(1);
    const batch = refused(
      session,
      {
        type: 'batch',
        commands: [{ type: 'subjectArea.create', name: '영역' }, command],
      },
      'validation',
      `${BROKEN}dictionary/standard.yaml: term "ga": unknown word "gone"`,
    );
    expect('index' in batch).toBe(false);
  });
});

/** The command rows of F05 appendix B, by code and case; the end check is the test above. */
const APPENDIX_B_ROWS = [
  'not-found: the target word',
  'not-found: the target term',
  'not-found: the target domain',
  'not-found: the file of a create',
  'not-found: no folder for a new dictionary file',
  'ambiguous-target: word',
  'ambiguous-target: term',
  'ambiguous-target: domain',
  'id-taken: word',
  'id-taken: term',
  'id-taken: domain',
  'validation: a malformed dictionary item',
  'validation: a new file inside a folder of another kind',
  'validation: a dictionary folder holding the model folder',
];

describe('거부 문구: 사전의 부록 B', () => {
  test('every command row of appendix B is in the table', () => {
    const met = new Set(ROWS.map((row) => row.row));
    expect(APPENDIX_B_ROWS.filter((row) => !met.has(row))).toEqual([]);
    // Each row of the table is a row of appendix B (one case may have two commands).
    for (const row of ROWS) {
      expect(
        APPENDIX_B_ROWS.some((name) => row.row === name) ||
          row.row ===
            'validation: a dictionary item whose data is not an object',
        row.row,
      ).toBe(true);
    }
  });
});

describe('거부 문구: 사전의 거부 순서', () => {
  // FR-01: schema, then the target (a create's file), then where the entry
  // goes (the new file's folder, a malformed item), then id-taken, then the
  // end check. Each pair meets two refusals; the earlier one wins.
  const pairs: [
    string,
    () => Model,
    Record<string, unknown>,
    RejectionCode,
    string,
  ][] = [
    [
      'schema before the file',
      () => dictionaryModel([words()]),
      { type: 'word.create', name: '', file: 'dictionary/nope.yaml' },
      'invalid-command',
      '/name must NOT have fewer than 1 characters',
    ],
    [
      'schema before id-taken',
      () => dictionaryModel([words()]),
      { type: 'word.create', id: 'cust', name: 1 },
      'invalid-command',
      '/name must be string',
    ],
    [
      'the file before id-taken',
      () => dictionaryModel([words()]),
      {
        type: 'word.create',
        id: 'cust',
        name: '가',
        file: 'dictionary/nope.yaml',
      },
      'not-found',
      'dictionary file "dictionary/nope.yaml" is not in the model',
    ],
    [
      'the file before the end check',
      () => dictionaryModel([words()]),
      {
        type: 'term.create',
        name: '가',
        words: ['gone'],
        file: 'dictionary/nope.yaml',
      },
      'not-found',
      'dictionary file "dictionary/nope.yaml" is not in the model',
    ],
    [
      'a malformed item before id-taken',
      () =>
        dictionaryModel([
          dictionaryItem('dictionary/a.yaml', { words: 3 }),
          words('dictionary/b.yaml'),
        ]),
      {
        type: 'word.create',
        id: 'cust',
        name: '가',
        file: 'dictionary/a.yaml',
      },
      'validation',
      `${BROKEN}dictionary file "dictionary/a.yaml" cannot be edited: its data is malformed`,
    ],
    [
      'no folder before the end check',
      () => dictionaryModel([], { manifest: manifestNaming([]) }),
      { type: 'term.create', name: '가', words: ['gone'] },
      'not-found',
      'the model has no dictionary folder for a new dictionary file',
    ],
    [
      'a folder of another kind before the end check',
      () => dictionaryModel([], { manifest: manifestNaming(['entities']) }),
      { type: 'term.create', name: '가', words: ['gone'] },
      'validation',
      `${BROKEN}dictionary file "entities/standard.yaml" cannot be created: it is inside the folder entities, whose files are read as another kind`,
    ],
    [
      'schema before the target',
      () => dictionaryModel([words()]),
      { type: 'word.update', id: 'nope', set: { id: 'x' } },
      'invalid-command',
      '/set must NOT have additional properties',
    ],
    [
      'a batch stops at its first refusal: a missing target before a shared one',
      twice,
      {
        type: 'batch',
        commands: [
          { type: 'word.delete', id: 'nope' },
          { type: 'word.delete', id: 'cust' },
        ],
      },
      'not-found',
      'commands[0]: word "nope" does not exist',
    ],
    [
      'the target before the end check',
      () => dictionaryModel([words()]),
      { type: 'term.update', id: 'nope', set: { words: ['gone'] } },
      'not-found',
      'term "nope" does not exist',
    ],
    [
      'id-taken before the end check',
      () => dictionaryModel([words()]),
      { type: 'term.create', id: 'cust_no', name: '가', words: ['gone'] },
      'id-taken',
      'term id "cust_no" is already used',
    ],
  ];

  test.each(pairs)('%s', (_name, model, command, code, message) => {
    const result = refused(openModel(model()), command, code, message);
    if (code !== 'invalid-command') expect(result.issues).toEqual([]);
  });
});
