import {
  createEditor,
  loadModel,
  writeChanges,
  type FileSystemAdapter,
} from '@erdmaker/core';
import { recordingFileSystem } from '../../core/src/testing/recording-fs.js';
import {
  exampleCopy,
  memoryFs,
  readAll,
  withFile,
  type Files,
} from './files.js';
import {
  countingFs,
  malformedListFs,
  reversedFs,
  type CountingFs,
} from './fs.js';

// The named fixtures of plan chapter 1 ("C.1 오류 행렬"). Each gives a new
// counting adapter over a memory adapter of the built core, so a test can
// also say that the call wrote nothing.

/** The changeset file text of `value`, as the server writes one (FR-03). */
export const changesetText = (value: unknown): string =>
  `${JSON.stringify(value, null, 2)}\n`;

/** The path of a changeset file of the model in `modelDir`. */
export const changesetFile = (id: string, modelDir = ''): string =>
  `${modelDir === '' ? '' : `${modelDir}/`}.erdmaker/changesets/${id}.json`;

/** A changeset of `commands` for the example model, written by hand (no record). */
export const handChangeset = (
  commands: readonly Record<string, unknown>[],
): string =>
  changesetText({
    version: 1,
    model: 'shop',
    createdAt: '2026-12-01T09:30:12Z',
    commands,
  });

/** An opened folder with no model. */
export const emptyFs = (): CountingFs => countingFs(memoryFs({}));

/** Two copies of the example, `a` and `b` (the same model id). */
export const twoCopiesFiles = (): Files => ({
  ...exampleCopy('a/'),
  ...exampleCopy('b/'),
});
export const twoCopies = (): CountingFs =>
  countingFs(memoryFs(twoCopiesFiles()));

/** `twoCopies` with `a/model.yaml` the two lines of appendix D's "깨진 `model.yaml`". */
export const brokenManifestA = (): CountingFs =>
  countingFs(
    memoryFs(withFile(twoCopiesFiles(), 'a/model.yaml', 'id: shop\nname: 3\n')),
  );

/**
 * The example with two pending changesets, `b1` and `a1`, under an adapter
 * that lists in reverse: the error must sort them itself.
 */
export const withPending = (): CountingFs => {
  let files = exampleCopy();
  for (const id of ['b1', 'a1']) {
    files = withFile(
      files,
      changesetFile(id),
      handChangeset([{ type: 'entity.update', id: 'tag', set: { name: id } }]),
    );
  }
  return countingFs(reversedFs(memoryFs(files)));
};

/** The example with `.erdmaker/changesets/bad.json` being `{`. */
export const brokenChangeset = (): CountingFs =>
  countingFs(memoryFs(withFile(exampleCopy(), changesetFile('bad'), '{')));

/** The id of the changeset of `idCollision`. */
export const COLLISION_ID = 'collide';

/**
 * Appendix D's "ID의 충돌": `delivery` (D.4) is in the files and a changeset
 * `collide` holds the relationship `order → delivery` and the rename of the
 * migrated `delivery.ord_no`, with its `generated`; then an unrelated
 * attribute `ord_no` was added to `delivery` outside.
 */
export async function idCollisionFiles(): Promise<Files> {
  const fs = memoryFs(exampleCopy());
  const loaded = await loadModel(fs, '');
  const result = createEditor(loaded.model).execute({
    type: 'batch',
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
        type: 'attribute.create',
        entity: 'delivery',
        id: 'ord_no',
        name: '다른번호',
        domain: 'number',
        physical: { name: 'OTHER_NO' },
      },
    ],
  });
  if (!result.ok) throw new Error(`idCollision: ${result.message}`);
  await writeChanges(fs, loaded.model, result.model);
  return withFile(
    await readAll(fs),
    changesetFile(COLLISION_ID),
    changesetText({
      version: 1,
      model: 'shop',
      createdAt: '2026-12-01T09:30:12Z',
      commands: [
        {
          type: 'relationship.create',
          kind: 'non-identifying',
          parent: 'order',
          child: 'delivery',
          id: 'order_delivery',
        },
        {
          type: 'attribute.update',
          entity: 'delivery',
          id: 'ord_no',
          set: { name: '배송주문번호' },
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
    }),
  );
}
export const idCollision = async (): Promise<CountingFs> =>
  countingFs(memoryFs(await idCollisionFiles()));

/** The example under an adapter whose `list` of the opened folder rejects with `EACCES`. */
export const listDenied = (): CountingFs => {
  const fs = recordingFileSystem({}, memoryFs(exampleCopy()));
  fs.faults.list.add('');
  return countingFs(fs);
};

/**
 * The example under an adapter whose listing of `entities` holds
 * `{ name: 42, kind: 'file' }`: given back, not refused (plan 2.24).
 */
export const malformedList = (): CountingFs =>
  countingFs(malformedListFs(memoryFs(exampleCopy()), 'entities'));

/** The example with a second file of the entity `dup` (two entities of one id). */
export const duplicateEntitiesFiles = (): Files => {
  const entity = (name: string, table: string) =>
    [
      'id: dup',
      `name: ${name}`,
      'physical:',
      `  name: ${table}`,
      'attributes:',
      '  - id: dup_no',
      '    name: 중복번호',
      '    domain: number',
      '    physical:',
      '      name: DUP_NO',
      '',
    ].join('\n');
  return {
    ...exampleCopy(),
    'entities/dup.yaml': entity('중복', 'DUP'),
    'entities/dup2.yaml': entity('중복2', 'DUP2'),
  };
};
export const duplicateEntities = (): CountingFs =>
  countingFs(memoryFs(duplicateEntitiesFiles()));

/** The example with two subject area files of the id `sa_dup`. */
export const duplicateSubjectAreasFiles = (): Files => ({
  ...exampleCopy(),
  'subject-areas/sa_dup.yaml': [
    'id: sa_dup',
    'name: 중복',
    'entities:',
    '  - tag',
    '',
  ].join('\n'),
  'subject-areas/sa_dup2.yaml': [
    'id: sa_dup',
    'name: 중복2',
    'entities:',
    '  - order',
    '',
  ].join('\n'),
});
export const duplicateSubjectAreas = (): CountingFs =>
  countingFs(memoryFs(duplicateSubjectAreasFiles()));

/** The example with `entities/bad.yaml` that cannot be read into the model (AC-17). */
export const unreadableEntityFiles = (): Files =>
  withFile(exampleCopy(), 'entities/bad.yaml', 'id: bad\nname: 3\n');

export const unreadableEntity = (): CountingFs => over(unreadableEntityFiles());

/**
 * The example with the second attribute of `entities/tag.yaml` given the
 * column name `TAG_NO` of the first: valid, but `exportDdl` refuses it
 * (plan chapter 1, `export-failed`).
 */
export const tagColumnClashFiles = (): Files => {
  const files = exampleCopy();
  const tag = files['entities/tag.yaml']!;
  const clashed = tag.replace('name: TAG_NM', 'name: TAG_NO');
  if (clashed === tag) throw new Error('tagColumnClash: no TAG_NM');
  return withFile(files, 'entities/tag.yaml', clashed);
};
export const tagColumnClash = (): CountingFs => over(tagColumnClashFiles());

/** A counting adapter over `files`. */
export const over = (files: Readonly<Files>): CountingFs =>
  countingFs(memoryFs(files));

export type { CountingFs, FileSystemAdapter };

/** A text of `n` code units (FR-10's limit is 1,000,000 of them). */
export const hugeText = (n: number): string => 'a'.repeat(n);

/** The changeset id of appendix D (fixed time and random value). */
export const D_ID = '20261201t093012z-3f9a1c';

/** Appendix D, call 4. */
export const D4 = {
  name: '배송',
  physical: { name: 'DELIVERY' },
  title: '배송 엔터티 추가',
  attributes: [
    {
      name: '배송번호',
      domain: 'number',
      nullable: false,
      physical: { name: 'DLVR_NO' },
      primaryKey: true,
    },
    {
      name: '배송일시',
      domain: 'datetime',
      physical: { name: 'DLVR_DTM' },
    },
  ],
};

/** Appendix D, call 5. */
export const D5 = {
  kind: 'non-identifying',
  parent: 'order',
  child: 'delivery',
  verbPhrase: { parentToChild: '배송된다' },
};

/** Appendix D "키 ID의 충돌": the entity `delivery` with no primary key. */
export const PKLESS_DELIVERY = {
  name: '배송',
  physical: { name: 'DELIVERY' },
  attributes: [
    { name: '배송순번', id: 'seq', domain: 'number', nullable: false },
  ],
};
