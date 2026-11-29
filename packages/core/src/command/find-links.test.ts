import { describe, expect, test } from 'vitest';
import type {
  Model,
  ModelItem,
  RelationshipData,
  SubtypeData,
} from '../model/types.js';
import { entityItem, handModel } from '../testing/editing.js';
import {
  findRelationship,
  findSubtype,
  findSubtypeMember,
  sharedLinkId,
} from './find.js';
import { InitialPaths } from './paths.js';
import { Working } from './working.js';

const working = (partial: Partial<Model>) =>
  new Working(
    handModel({
      entities: [entityItem('p'), entityItem('c')],
      ...partial,
    }),
    {
      initial: new InitialPaths([]),
      reservedKeys: new Set(),
      dictionaryFolders: [],
    },
  );

let files = 0;

const relationship = (id: string): ModelItem<RelationshipData> => ({
  file: `relationships/${id}-${(files += 1)}.yaml`,
  data: { id, kind: 'non-identifying', parent: 'p', child: 'c' },
});

const subtype = (id: string, members: string[]): ModelItem<SubtypeData> => ({
  file: `subtypes/${id}-${(files += 1)}.yaml`,
  data: {
    id,
    supertype: 'p',
    members: members.map((member) => ({ id: member, entity: 'c' })),
  },
});

const ambiguous = (message: string) => ({
  ok: false,
  code: 'ambiguous-target',
  message,
});
const missing = (message: string) => ({
  ok: false,
  code: 'not-found',
  message,
});

describe('관계와 서브타입 찾기', () => {
  test('a relationship, a subtype and a member are found by id', () => {
    const state = working({
      relationships: [relationship('r0'), relationship('r')],
      subtypes: [subtype('s0', ['a']), subtype('s', ['m1', 'm2'])],
    });
    expect(findRelationship(state, 'r')).toEqual({ ok: true, position: 1 });
    expect(findSubtype(state, 's')).toEqual({ ok: true, position: 1 });
    expect(findSubtypeMember(state, 1, 's', 'm2')).toEqual({
      ok: true,
      position: 1,
    });
  });

  test('the target messages of appendix B: three not-found, two ambiguous-target', () => {
    const state = working({
      relationships: [relationship('r')],
      subtypes: [
        subtype('s', ['m', 'm', 'only']),
        subtype('t', ['x']),
        subtype('t', ['y']),
      ],
    });
    expect(findRelationship(state, 'nope')).toEqual(
      missing('relationship "nope" does not exist'),
    );
    expect(findSubtype(state, 'nope')).toEqual(
      missing('subtype "nope" does not exist'),
    );
    expect(findSubtypeMember(state, 0, 's', 'nope')).toEqual(
      missing('member "nope" does not exist in subtype "s"'),
    );
    // A member of another subtype is not one of this subtype.
    expect(findSubtypeMember(state, 0, 's', 'x')).toEqual(
      missing('member "x" does not exist in subtype "s"'),
    );
    // A relationship is not a member, nor a member a relationship.
    expect(findSubtypeMember(state, 0, 's', 'r')).toEqual(
      missing('member "r" does not exist in subtype "s"'),
    );
    expect(findRelationship(state, 'only')).toEqual(
      missing('relationship "only" does not exist'),
    );
    expect(findSubtype(state, 't')).toEqual(
      ambiguous('subtype "t" is not unique in the model'),
    );
    expect(findSubtypeMember(state, 0, 's', 'm')).toEqual(
      ambiguous('member "m" is not unique in subtype "s"'),
    );
  });

  test('two relationships with one id: the relationship is not unique', () => {
    const state = working({
      relationships: [relationship('r'), relationship('r')],
    });
    expect(findRelationship(state, 'r')).toEqual(
      ambiguous('relationship "r" is not unique in the model'),
    );
  });

  test('a link id shared by two relationships, two members, or a relationship and a member', () => {
    const relationships = working({
      relationships: [relationship('r'), relationship('r')],
    });
    expect(sharedLinkId(relationships, ['r'])).toEqual(
      ambiguous('relationship "r" is not unique in the model'),
    );
    const members = working({
      subtypes: [subtype('s', ['m']), subtype('t', ['m'])],
    });
    expect(findSubtypeMember(members, 0, 's', 'm')).toEqual({
      ok: true,
      position: 0,
    });
    expect(sharedLinkId(members, ['m'])).toEqual(
      ambiguous('relationship "m" is not unique in the model'),
    );
    const mixed = working({
      relationships: [relationship('l')],
      subtypes: [subtype('s', ['l'])],
    });
    expect(findRelationship(mixed, 'l')).toEqual({ ok: true, position: 0 });
    expect(findSubtypeMember(mixed, 0, 's', 'l')).toEqual({
      ok: true,
      position: 0,
    });
    expect(sharedLinkId(mixed, ['l'])).toEqual(
      ambiguous('relationship "l" is not unique in the model'),
    );
  });

  test('of several shared ids the first in code unit order; none shared, none', () => {
    const state = working({
      relationships: [
        relationship('b'),
        relationship('b'),
        relationship('a'),
        relationship('a'),
        relationship('B'),
        relationship('B'),
        relationship('u'),
      ],
    });
    expect(sharedLinkId(state, ['b', 'u', 'a', 'B'])).toEqual(
      ambiguous('relationship "B" is not unique in the model'),
    );
    expect(sharedLinkId(state, ['u', 'nope'])).toBeUndefined();
    expect(sharedLinkId(state, [])).toBeUndefined();
  });

  test('a relationship that breaks the schema is found, and so is its subtype with members that are not records', () => {
    const state = working({
      relationships: [
        {
          file: 'relationships/r.yaml',
          data: { id: 'r', kind: 'foo', parent: 5 },
        } as unknown as ModelItem<RelationshipData>,
      ],
      subtypes: [
        {
          file: 'subtypes/s.yaml',
          data: { id: 's', supertype: 'p', members: null },
        } as unknown as ModelItem<SubtypeData>,
      ],
    });
    expect(findRelationship(state, 'r')).toEqual({ ok: true, position: 0 });
    expect(findSubtype(state, 's')).toEqual({ ok: true, position: 0 });
    expect(findSubtypeMember(state, 0, 's', 'm')).toEqual(
      missing('member "m" does not exist in subtype "s"'),
    );
  });
});
