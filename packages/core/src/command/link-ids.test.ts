import { describe, expect, test } from 'vitest';
import {
  chooseId,
  idBase,
  idProblem,
  type IdSpace,
  relationshipId,
} from './ids.js';
import type { FileSpace } from './paths.js';

/** The namespace of relationships and members, faked over sets (F03 plan decision 7). */
function space(
  ids: string[] = [],
  usedFiles: string[] = [],
): Extract<IdSpace, { kind: 'relationship' }> {
  const used = new Set(usedFiles);
  const taken = new Set(ids);
  const files: FileSpace = {
    fileOf: (id) => `relationships/${id}.yaml`,
    dictionaryFolderOf: () => undefined,
    isUsed: (path) => used.has(path),
    otherCase: () => undefined,
  };
  return { kind: 'relationship', hasId: (id) => taken.has(id), files };
}

const source = (extra: { name?: string; physicalName?: string } = {}) => ({
  kind: 'relationship' as const,
  parent: 'a',
  child: 'b',
  ...extra,
});

describe('ID 만들기: 관계', () => {
  test('the material is physical.name, then name, then <parent>_<child>', () => {
    expect(
      relationshipId(
        space(),
        source({ physicalName: 'FK_ORDERS_CUSTOMER', name: '주문' }),
      ),
    ).toEqual({ ok: true, id: 'fk_orders_customer' });
    expect(relationshipId(space(), source({ name: '주문한다' }))).toEqual({
      ok: true,
      id: 'jumunhanda',
    });
    expect(relationshipId(space(), source())).toEqual({ ok: true, id: 'a_b' });
    // A material with no slug passes to the next.
    expect(
      relationshipId(space(), source({ physicalName: '___', name: '漢字' })),
    ).toEqual({ ok: true, id: 'a_b' });
  });

  test('relationships and members share the namespace: a second a → b is a_b_2', () => {
    expect(relationshipId(space(['a_b']), source())).toEqual({
      ok: true,
      id: 'a_b_2',
    });
    expect(relationshipId(space(['a_b', 'a_b_2']), source())).toEqual({
      ok: true,
      id: 'a_b_3',
    });
  });

  test('con is reason 2, a file in use reason 4: the next candidate', () => {
    expect(relationshipId(space(), source({ name: 'CON' }))).toEqual({
      ok: true,
      id: 'con_2',
    });
    expect(
      relationshipId(space([], ['relationships/a_b.yaml']), source()),
    ).toEqual({ ok: true, id: 'a_b_2' });
  });

  test('a given id is refused with the relationship messages', () => {
    expect(idProblem(space(['a_b']), 'a_b')).toBe(
      'relationship id "a_b" is already used',
    );
    expect(idProblem(space(), 'con')).toBe(
      'relationship id "con" cannot be used: it is a reserved file name on Windows',
    );
    expect(idProblem(space([], ['relationships/x.yaml']), 'x')).toBe(
      'relationship id "x" cannot be used: relationships/x.yaml is already in use',
    );
    expect(idProblem(space(), 'free')).toBeUndefined();
  });

  test('a long <parent>_<child> is cut to 63 characters', () => {
    const made = relationshipId(space(), {
      kind: 'relationship',
      parent: 'p'.repeat(40),
      child: 'c'.repeat(40),
    });
    expect(made).toEqual({
      ok: true,
      id: `${'p'.repeat(40)}_${'c'.repeat(22)}`,
    });
  });
});

describe('ID 만들기: 서브타입과 멤버', () => {
  const subtypes = (
    ids: string[] = [],
    usedFiles: string[] = [],
  ): Extract<IdSpace, { kind: 'subtype' }> => {
    const used = new Set(usedFiles);
    const taken = new Set(ids);
    return {
      kind: 'subtype',
      hasId: (id) => taken.has(id),
      files: {
        fileOf: (id) => `subtypes/${id}.yaml`,
        dictionaryFolderOf: () => undefined,
        isUsed: (path) => used.has(path),
        otherCase: () => undefined,
      },
    };
  };
  const members = (
    ids: string[] = [],
  ): Extract<IdSpace, { kind: 'member' }> => {
    const taken = new Set(ids);
    return { kind: 'member', hasId: (id) => taken.has(id) };
  };

  test('a subtype is made from <supertype>_type, a member from <supertype>_<entity> (F04 FR-01)', () => {
    expect(idBase({ kind: 'subtype', supertype: 's' })).toBe('s_type');
    expect(idBase({ kind: 'member', supertype: 's', entity: 'm1' })).toBe(
      's_m1',
    );
    expect(chooseId(subtypes(['s_type']), 's_type')).toEqual({
      ok: true,
      id: 's_type_2',
    });
    expect(chooseId(members(['s_m1']), 's_m1')).toEqual({
      ok: true,
      id: 's_m1_2',
    });
  });

  test('a subtype id has the five reasons, a member id reason 1 only', () => {
    expect(idProblem(subtypes(['t']), 't')).toBe(
      'subtype id "t" is already used',
    );
    expect(idProblem(subtypes(), 'con')).toBe(
      'subtype id "con" cannot be used: it is a reserved file name on Windows',
    );
    expect(idProblem(subtypes([], ['subtypes/t.yaml']), 't')).toBe(
      'subtype id "t" cannot be used: subtypes/t.yaml is already in use',
    );
    expect(idProblem(members(['m']), 'm')).toBe(
      'member id "m" is already used',
    );
    expect(idProblem(members(), 'con')).toBeUndefined();
    expect(chooseId(members(), 'con')).toEqual({ ok: true, id: 'con' });
  });
});
