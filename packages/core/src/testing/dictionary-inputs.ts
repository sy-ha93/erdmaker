/**
 * Dictionary commands `execute` refuses with `invalid-command` (F05 AC-01,
 * plan decision 10): kept apart from `REJECTED_INPUTS`, whose rows other
 * tests count. `message` is the whole message.
 */
export interface DictionaryRejectedInput {
  name: string;
  input: () => unknown;
  message: string;
}

export const DICTIONARY_REJECTED_INPUTS: readonly DictionaryRejectedInput[] = [
  {
    name: 'a term.create with words: []',
    input: () => ({ type: 'term.create', name: '고객번호', words: [] }),
    message: '/words must NOT have fewer than 1 items',
  },
  {
    name: 'a domain.create without dataType',
    input: () => ({ type: 'domain.create', name: '번호' }),
    message: "/ must have required property 'dataType'",
  },
  {
    name: 'a word.create with file: ""',
    input: () => ({ type: 'word.create', name: '고객', file: '' }),
    message: '/file must NOT have fewer than 1 characters',
  },
  {
    name: 'a term.create with file: ""',
    input: () => ({ type: 'term.create', name: '고객번호', file: '' }),
    message: '/file must NOT have fewer than 1 characters',
  },
  {
    name: 'a domain.create with file: ""',
    input: () => ({
      type: 'domain.create',
      name: '번호',
      dataType: { base: 'integer' },
      file: '',
    }),
    message: '/file must NOT have fewer than 1 characters',
  },
  {
    name: 'a word.create whose synonyms hold one text twice',
    input: () => ({
      type: 'word.create',
      name: '고객',
      synonyms: ['손님', '손님'],
    }),
    message:
      '/synonyms must NOT have duplicate items (items ## 1 and 0 are identical)',
  },
  {
    name: 'a word.create whose forbiddenWords hold one text twice',
    input: () => ({
      type: 'word.create',
      name: '고객',
      forbiddenWords: ['회원', '회원'],
    }),
    message:
      '/forbiddenWords must NOT have duplicate items (items ## 1 and 0 are identical)',
  },
  {
    name: 'a term.create whose synonyms hold one text twice',
    input: () => ({
      type: 'term.create',
      name: '고객번호',
      synonyms: ['a', 'a'],
    }),
    message:
      '/synonyms must NOT have duplicate items (items ## 1 and 0 are identical)',
  },
  {
    name: 'a word.create with an empty synonym',
    input: () => ({ type: 'word.create', name: '고객', synonyms: [''] }),
    message: '/synonyms/0 must NOT have fewer than 1 characters',
  },
  {
    name: 'a word.create with an empty name',
    input: () => ({ type: 'word.create', name: '' }),
    message: '/name must NOT have fewer than 1 characters',
  },
  {
    name: 'a term.create with a word that is no id',
    input: () => ({ type: 'term.create', name: '고객번호', words: ['Cust'] }),
    message: '/words/0 must match pattern "^[a-z0-9][a-z0-9_-]{0,62}$"',
  },
  {
    name: 'a domain.create without a name',
    input: () => ({ type: 'domain.create', dataType: { base: 'integer' } }),
    message: "/ must have required property 'name'",
  },
  {
    name: 'a word.create with a key of another kind',
    input: () => ({ type: 'word.create', name: '고객', physicalName: 'CUST' }),
    message: '/ must NOT have additional properties',
  },
  {
    name: 'a word.update whose set holds an id',
    input: () => ({ type: 'word.update', id: 'cust', set: { id: 'x' } }),
    message: '/set must NOT have additional properties',
  },
  {
    name: 'a term.update whose set holds an id',
    input: () => ({ type: 'term.update', id: 'cust_no', set: { id: 'x' } }),
    message: '/set must NOT have additional properties',
  },
  {
    name: 'a domain.update whose set holds an id',
    input: () => ({ type: 'domain.update', id: 'number', set: { id: 'x' } }),
    message: '/set must NOT have additional properties',
  },
  {
    name: 'a word.update that unsets the name',
    input: () => ({ type: 'word.update', id: 'cust', unset: ['name'] }),
    message: '/unset/0 must be equal to one of the allowed values',
  },
  {
    name: 'a term.update that unsets the name',
    input: () => ({ type: 'term.update', id: 'cust_no', unset: ['name'] }),
    message: '/unset/0 must be equal to one of the allowed values',
  },
  {
    name: 'a domain.update that unsets the type',
    input: () => ({ type: 'domain.update', id: 'number', unset: ['type'] }),
    message: '/unset/0 must be equal to one of the allowed values',
  },
  {
    name: 'a domain.update that unsets the name',
    input: () => ({ type: 'domain.update', id: 'number', unset: ['name'] }),
    message: '/unset/0 must be equal to one of the allowed values',
  },
  {
    name: 'a term.update whose set.words is empty',
    input: () => ({ type: 'term.update', id: 'cust_no', set: { words: [] } }),
    message: '/set/words must NOT have fewer than 1 items',
  },
  {
    name: 'a word.update whose set.synonyms hold one text twice',
    input: () => ({
      type: 'word.update',
      id: 'cust',
      set: { synonyms: ['a', 'a'] },
    }),
    message:
      '/set/synonyms must NOT have duplicate items (items ## 1 and 0 are identical)',
  },
  {
    name: 'a word.update that unsets one field twice',
    input: () => ({
      type: 'word.update',
      id: 'cust',
      unset: ['definition', 'definition'],
    }),
    message:
      '/unset must NOT have duplicate items (items ## 0 and 1 are identical)',
  },
  {
    name: 'a word.update whose set.name is empty',
    input: () => ({ type: 'word.update', id: 'cust', set: { name: '' } }),
    message: '/set/name must NOT have fewer than 1 characters',
  },
  {
    name: 'a word.delete with a file',
    input: () => ({
      type: 'word.delete',
      id: 'cust',
      file: 'dictionary/standard.yaml',
    }),
    message: '/ must NOT have additional properties',
  },
  {
    name: 'a domain.delete without an id',
    input: () => ({ type: 'domain.delete' }),
    message: "/ must have required property 'id'",
  },
];

/** Dictionary commands the schemas must take although they look close to a refused one. */
export const DICTIONARY_ACCEPTED_INPUTS: readonly {
  name: string;
  input: () => unknown;
}[] = [
  {
    name: 'a term.create whose words hold one id twice',
    input: () => ({
      type: 'term.create',
      name: '번호번호',
      words: ['no', 'no'],
    }),
  },
  {
    name: 'a word.create with one synonym',
    input: () => ({ type: 'word.create', name: '고객', synonyms: ['손님'] }),
  },
  {
    name: 'a word.create with empty synonyms and forbidden words',
    input: () => ({
      type: 'word.create',
      name: '고객',
      synonyms: [],
      forbiddenWords: [],
    }),
  },
  {
    name: 'a word.update that sets and unsets one field',
    input: () => ({
      type: 'word.update',
      id: 'cust',
      set: { abbreviation: 'NEW' },
      unset: ['abbreviation'],
    }),
  },
  {
    name: 'a term.update whose set.words hold one id twice',
    input: () => ({
      type: 'term.update',
      id: 'cust_no',
      set: { words: ['no', 'no'] },
    }),
  },
  {
    name: 'an update with an empty set and an empty unset',
    input: () => ({ type: 'domain.update', id: 'number', set: {}, unset: [] }),
  },
  {
    name: 'a term.create with an empty physicalName',
    input: () => ({ type: 'term.create', name: '고객번호', physicalName: '' }),
  },
];
