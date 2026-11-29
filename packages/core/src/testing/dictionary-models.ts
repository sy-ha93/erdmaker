import type { Command } from '../command/types.js';
import type {
  DictionaryData,
  ManifestData,
  Model,
  ModelItem,
} from '../model/types.js';
import { handModel } from './editing.js';

/** The dictionary file of the example and of a new dictionary (F05 FR-01). */
export const STANDARD = 'dictionary/standard.yaml';

/** A dictionary item at `file`. */
export const dictionaryItem = (
  file: string,
  data: unknown,
): ModelItem<DictionaryData> => ({ file, data: data as DictionaryData });

/**
 * The department dictionary of F05 section 6: `dept` (부서, DEPT), `head`
 * (장, HEAD), `sub` (부, SUB), `chief` (서장, CHIEF), `nm` (명, NM), `cnt`
 * (명, CNT) and `cd` (코드, no abbreviation), in this order, in one file.
 */
export function departmentDictionary(
  file = STANDARD,
): ModelItem<DictionaryData> {
  return dictionaryItem(file, {
    words: [
      { id: 'dept', name: '부서', abbreviation: 'DEPT' },
      { id: 'head', name: '장', abbreviation: 'HEAD' },
      { id: 'sub', name: '부', abbreviation: 'SUB' },
      { id: 'chief', name: '서장', abbreviation: 'CHIEF' },
      { id: 'nm', name: '명', abbreviation: 'NM' },
      { id: 'cnt', name: '명', abbreviation: 'CNT' },
      { id: 'cd', name: '코드' },
    ],
  });
}

/** A manifest item whose data names the dictionary folders `folders`. */
export const manifestNaming = (
  folders: readonly string[],
  dir = '',
): ModelItem<ManifestData> => ({
  file: dir === '' ? 'model.yaml' : `${dir}/model.yaml`,
  data: {
    formatVersion: '0.1',
    id: 'm',
    name: 'M',
    dictionaries: [...folders],
  } as ManifestData,
});

/** A hand-made model with these dictionary items and no manifest (folder `dictionary`). */
export const dictionaryModel = (
  dictionaries: readonly ModelItem<DictionaryData>[],
  partial: Partial<Model> = {},
): Model => handModel({ dictionaries: [...dictionaries], ...partial });

/**
 * The seventeen commands of F05 appendix C, in its order: the five words
 * and the four terms without an id, the eight domains with theirs, every
 * other field the example's.
 */
export const APPENDIX_C: readonly Command[] = [
  {
    type: 'word.create',
    name: '고객',
    englishName: 'customer',
    abbreviation: 'CUST',
    synonyms: ['손님'],
    forbiddenWords: ['회원'],
  },
  {
    type: 'word.create',
    name: '주문',
    englishName: 'order',
    abbreviation: 'ORD',
  },
  {
    type: 'word.create',
    name: '번호',
    englishName: 'number',
    abbreviation: 'NO',
    classifier: true,
  },
  {
    type: 'word.create',
    name: '명',
    englishName: 'name',
    abbreviation: 'NM',
    classifier: true,
  },
  {
    type: 'word.create',
    name: '일시',
    englishName: 'datetime',
    abbreviation: 'DTM',
    classifier: true,
  },
  {
    type: 'domain.create',
    id: 'number',
    name: '번호',
    category: '번호',
    dataType: { base: 'integer' },
    physicalTypes: { postgresql: 'bigint', mysql: 'bigint' },
  },
  {
    type: 'domain.create',
    id: 'name',
    name: '명',
    category: '명',
    dataType: { base: 'string', length: 100 },
  },
  {
    type: 'domain.create',
    id: 'code',
    name: '코드',
    category: '코드',
    dataType: { base: 'string', length: 10 },
  },
  {
    type: 'domain.create',
    id: 'amount',
    name: '금액',
    category: '금액',
    dataType: { base: 'decimal', precision: 15, scale: 2 },
  },
  {
    type: 'domain.create',
    id: 'quantity',
    name: '수량',
    category: '수량',
    dataType: { base: 'integer' },
  },
  {
    type: 'domain.create',
    id: 'datetime',
    name: '일시',
    category: '일시',
    dataType: { base: 'datetime' },
  },
  {
    type: 'domain.create',
    id: 'date',
    name: '일자',
    category: '일자',
    dataType: { base: 'date' },
  },
  {
    type: 'domain.create',
    id: 'customer_type',
    name: '고객유형코드',
    category: '코드',
    dataType: { base: 'string', length: 1 },
    validValues: [
      { value: 'P', meaning: '개인' },
      { value: 'C', meaning: '법인' },
    ],
  },
  {
    type: 'term.create',
    name: '고객번호',
    words: ['cust', 'no'],
    physicalName: 'CUST_NO',
    domain: 'number',
  },
  {
    type: 'term.create',
    name: '고객명',
    words: ['cust', 'nm'],
    physicalName: 'CUST_NM',
    domain: 'name',
  },
  {
    type: 'term.create',
    name: '주문번호',
    words: ['ord', 'no'],
    physicalName: 'ORD_NO',
    domain: 'number',
  },
  {
    type: 'term.create',
    name: '주문일시',
    words: ['ord', 'dtm'],
    physicalName: 'ORD_DTM',
    domain: 'datetime',
  },
];

/**
 * A large dictionary in one file (F05 FR-11): `words` words `단어<i>`
 * (abbreviation `W<i>`), `terms` terms of two words each, with a
 * `physicalName` and the domain `number`, and that one domain.
 */
export function bigDictionary(
  words: number,
  terms: number,
  file = STANDARD,
): ModelItem<DictionaryData> {
  const data: Required<Pick<DictionaryData, 'words' | 'terms' | 'domains'>> = {
    words: [],
    terms: [],
    domains: [{ id: 'number', name: '번호', type: { base: 'integer' } }],
  };
  for (let i = 0; i < words; i += 1) {
    data.words.push({ id: `w${i}`, name: `단어${i}`, abbreviation: `W${i}` });
  }
  for (let i = 0; i < terms; i += 1) {
    const a = i % words;
    const b = Math.floor(i / words) % words;
    data.terms.push({
      id: `t${i}`,
      name: `단어${a}단어${b}`,
      words: [`w${a}`, `w${b}`],
      physicalName: `W${a}_W${b}`,
      domain: 'number',
    });
  }
  return dictionaryItem(file, data);
}
