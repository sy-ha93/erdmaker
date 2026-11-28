import { describe, expect, test, vi } from 'vitest';
import { createMemoryFileSystem } from '../fs/memory.js';
import { loadModel } from '../model/load.js';
import { serializeModel } from '../model/serialize.js';
import { handModel, succeeded } from '../testing/editing.js';
import { entity, rel } from '../testing/link-models.js';
import { relationshipOf, scenario } from '../testing/link-scenario.js';
import { relationshipId } from './ids.js';
import { rolenameNeeds } from './sync/needs.js';
import { writeChanges } from './write-changes.js';

// The one id function of relationships, watched: the handler and
// rolenameNeeds must call this very function (plan 5.2, decision 7).
vi.mock('./ids.js', async (original) => {
  const actual = await original<typeof import('./ids.js')>();
  return { ...actual, relationshipId: vi.fn(actual.relationshipId) };
});

const ab = () => handModel({ entities: [entity('a', []), entity('b', [])] });

const create = (extra: Record<string, unknown> = {}) => ({
  type: 'relationship.create',
  kind: 'non-identifying',
  parent: 'a',
  child: 'b',
  ...extra,
});

describe('다대다와 서브타입', () => {
  test('many-to-many stores the relationship only: both entities stay, the file is relationships/a_b.yaml', () => {
    const start = ab();
    const { editor, result } = scenario(
      start,
      create({ kind: 'many-to-many' }),
    );
    expect(succeeded(result)).toMatchObject({ id: 'a_b', issues: [] });
    expect(editor.model.entities[0]).toBe(start.entities[0]);
    expect(editor.model.entities[1]).toBe(start.entities[1]);
    expect(editor.model.relationships[0]).toEqual({
      file: 'relationships/a_b.yaml',
      data: { id: 'a_b', kind: 'many-to-many', parent: 'a', child: 'b' },
    });
  });

  test('many-to-many migrates nothing, though its parent has a primary key', () => {
    const start = handModel({
      entities: [
        entity('a', ['id'], [['pk', 'primary', ['id']]]),
        entity('b', []),
      ],
    });
    const { editor, result } = scenario(
      start,
      create({ kind: 'many-to-many' }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model.entities[1]).toBe(start.entities[1]);
  });

  test('resolvedBy is stored only: an unknown entity is the R02 of the end, made later in the batch it is fine', () => {
    const m2m = create({ kind: 'many-to-many', resolvedBy: 'nope' });
    const { result } = scenario(ab(), m2m);
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message:
        'The command would break the model: relationships/a_b.yaml: unknown resolvedBy entity "nope"',
      issues: [
        {
          rule: 'R02',
          severity: 'error',
          file: 'relationships/a_b.yaml',
          path: '/resolvedBy',
          message: 'unknown resolvedBy entity "nope"',
        },
      ],
    });
    const later = scenario(ab(), {
      type: 'batch',
      commands: [m2m, { type: 'entity.create', id: 'nope', name: 'Nope' }],
    });
    expect(succeeded(later.result).issues).toEqual([]);
    expect(relationshipOf(later.editor.model, 'a_b')!.resolvedBy).toBe('nope');
  });
});

describe('ID와 경로', () => {
  test('a relationship id con is refused for reason 2; a second a → b without a name is a_b_2', () => {
    const { result } = scenario(
      ab(),
      create({ kind: 'many-to-many', id: 'con' }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'id-taken',
      message:
        'relationship id "con" cannot be used: it is a reserved file name on Windows',
      issues: [],
    });
    const twice = scenario(ab(), {
      type: 'batch',
      commands: [
        create({ kind: 'many-to-many' }),
        create({ kind: 'many-to-many' }),
      ],
    });
    expect(succeeded(twice.result).ids).toEqual(['a_b', 'a_b_2']);
    expect(twice.editor.model.relationships[1]!.file).toBe(
      'relationships/a_b_2.yaml',
    );
  });

  test('a given id taken by a relationship or a member is refused; a reserved relationships/a_b.yaml moves the id on', () => {
    const model = handModel({
      entities: [
        entity('a', []),
        entity('b', []),
        entity('s', ['k'], [['pk', 'primary', ['k']]]),
        entity('t', []),
      ],
      relationships: [rel('r', 'many-to-many', 'a', 'b')],
      subtypes: [
        {
          file: 'subtypes/st.yaml',
          data: {
            id: 'st',
            supertype: 's',
            members: [{ id: 'm', entity: 't' }],
          },
        },
      ],
    });
    for (const id of ['r', 'm']) {
      expect(
        scenario(model, create({ kind: 'many-to-many', id })).result,
      ).toEqual({
        ok: false,
        code: 'id-taken',
        message: `relationship id "${id}" is already used`,
        issues: [],
      });
    }
    const reserved = scenario(ab(), create({ kind: 'many-to-many' }), {
      reservedFiles: ['relationships/a_b.yaml'],
    });
    expect(succeeded(reserved.result).id).toBe('a_b_2');
  });

  test('relationship.create without an id calls the one id function of relationships, and takes what it gives', () => {
    const watched = vi.mocked(relationshipId);
    watched.mockClear();
    const { result } = scenario(
      ab(),
      create({ kind: 'many-to-many', name: 'Owns' }),
    );
    expect(watched).toHaveBeenCalledTimes(1);
    const given = watched.mock.results[0]!.value as { ok: true; id: string };
    expect(succeeded(result).id).toBe(given.id);
    expect(given.id).toBe('owns');
    watched.mockClear();
    rolenameNeeds(ab(), { parent: 'a', child: 'b', kind: 'non-identifying' });
    expect(watched).toHaveBeenCalledTimes(1);
  });

  test('a model the commands made loads back with no issue and serializes the same', async () => {
    const files = {
      'model.yaml': 'formatVersion: "0.1"\nid: m\nname: M\n',
    };
    const fs = createMemoryFileSystem(files);
    const start = (await loadModel(fs, '')).model;
    const { editor, result } = scenario(start, {
      type: 'batch',
      commands: [
        { type: 'entity.create', id: 'a', name: 'A' },
        {
          type: 'attribute.create',
          entity: 'a',
          id: 'id',
          name: 'ID',
          dataType: { base: 'integer' },
        },
        {
          type: 'key.create',
          entity: 'a',
          kind: 'primary',
          attributes: ['id'],
        },
        { type: 'entity.create', id: 'b', name: 'B' },
        create({ kind: 'identifying', cardinality: { child: 'one-or-more' } }),
        create({ kind: 'many-to-many', id: 'ab_m2m' }),
      ],
    });
    expect(succeeded(result).issues).toEqual([]);
    await writeChanges(fs, start, editor.model);
    const loaded = await loadModel(fs, '');
    expect(loaded.issues).toEqual([]);
    expect(serializeModel(loaded.model)).toEqual(serializeModel(editor.model));
  });
});
