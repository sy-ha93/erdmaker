import type { DictionaryKind } from '../dictionary/read.js';
import {
  findDictionaryEntry,
  type HandlerResult,
  type Refusal,
} from '../find.js';
import { chooseId, idBase, type IdSource, idProblem } from '../ids.js';
import type {
  DomainCreateCommand,
  TermCreateCommand,
  WordCreateCommand,
} from '../types.js';
import type { Working } from '../working.js';
import { copyFields } from './members.js';
import { applyUpdate, type Fields } from './update.js';

const BROKEN = 'The command would break the model: ';

type RefusalCode = Refusal extends { code: infer C } ? C : never;

const refusal = (code: RefusalCode, message: string): Refusal => ({
  ok: false,
  code,
  message,
});

/** The fields of `word.create` after `name`, as the entry keeps them. */
const WORD_FIELDS = [
  'englishName',
  'abbreviation',
  'definition',
  'classifier',
  'synonyms',
  'forbiddenWords',
  'ext',
] as const;

/** The fields of `term.create` after `name`. */
const TERM_FIELDS = [
  'words',
  'physicalName',
  'domain',
  'definition',
  'synonyms',
  'ext',
] as const;

/** The fields of `domain.create` after `name` and the type. */
const DOMAIN_FIELDS = [
  'category',
  'physicalTypes',
  'validValues',
  'default',
  'definition',
  'ext',
] as const;

/** Where a create's entry goes: an item of the model, or a new dictionary file. */
type Destination =
  { ok: true; item: number } | { ok: true; newFile: string } | Refusal;

/**
 * Where the entry of a create goes (F05 FR-01, "들어갈 항목", "새 사전
 * 파일"): the item with the `file` given (exact text), else the first item
 * whose data has the list of `kind`, else the first item; with no item, a
 * new dictionary file. Refused, in this order: a `file` the model has not
 * (`not-found`), no folder for a new file (`not-found`), a new file that
 * would not load back as a dictionary, an item that cannot be edited
 * (`validation`, before it is owned).
 */
function destinationOf(
  working: Working,
  kind: DictionaryKind,
  file: string | undefined,
): Destination {
  let item: number;
  if (file !== undefined) {
    const at = working.dictionaryWithFile(file);
    if (at === undefined) {
      return refusal(
        'not-found',
        `dictionary file "${file}" is not in the model`,
      );
    }
    item = at;
  } else if (working.dictionaryCount() === 0) {
    const made = working.newDictionaryFile();
    if (made.ok) return { ok: true, newFile: made.file };
    if (made.problem === 'no-folder') {
      return refusal(
        'not-found',
        'the model has no dictionary folder for a new dictionary file',
      );
    }
    const why =
      made.problem === 'other-kind'
        ? `it is inside the folder ${made.folder}, whose files are read as another kind`
        : `the dictionary folder ${made.folder} holds the model folder`;
    return refusal(
      'validation',
      `${BROKEN}dictionary file "${made.file}" cannot be created: ${why}`,
    );
  } else {
    // No command removes a dictionary item, so the first is at 0.
    item = working.firstDictionaryWith(kind) ?? 0;
  }
  if (!working.isEditableDictionary(item, kind)) {
    const at = working.item('dictionaries', item).file;
    return refusal(
      'validation',
      `${BROKEN}dictionary file "${at}" cannot be edited: its data is malformed`,
    );
  }
  return { ok: true, item };
}

/** The id of a new entry: the one given unless taken, else made from its material (F05 FR-01). */
function entryId(
  working: Working,
  kind: DictionaryKind,
  given: string | undefined,
  source: IdSource,
): { ok: true; id: string } | Refusal {
  const space = working.dictionarySpace(kind);
  if (given !== undefined) {
    const problem = idProblem(space, given);
    return problem === undefined
      ? { ok: true, id: given }
      : refusal('id-taken', problem);
  }
  const choice = chooseId(space, idBase(source));
  return choice.ok ? choice : refusal('id-taken', choice.message);
}

/**
 * A create of `kind`: where the entry goes, then its id, then the entry
 * made by `make` put at the end of its list (and a new dictionary item
 * first, when there was none). Changes nothing else: no entity, no mark.
 */
function create(
  working: Working,
  kind: DictionaryKind,
  command: { id?: string; file?: string },
  source: IdSource,
  make: (id: string) => Fields,
): HandlerResult {
  const destination = destinationOf(working, kind, command.file);
  if (!destination.ok) return destination;
  const id = entryId(working, kind, command.id, source);
  if (!id.ok) return id;
  let item: number;
  if ('newFile' in destination) {
    working.addDictionaryItem(destination.newFile);
    item = working.cells('dictionaries').length - 1;
  } else {
    item = destination.item;
  }
  working.addDictionaryEntry(item, kind, make(id.id));
  return { ok: true, id: id.id };
}

/** `word.create` (F05 appendix A). The values are the command's own copy: no one else holds them. */
export function createWord(
  command: WordCreateCommand,
  working: Working,
): HandlerResult {
  return create(
    working,
    'word',
    command,
    {
      kind: 'word',
      name: command.name,
      englishName: command.englishName,
      abbreviation: command.abbreviation,
    },
    (id) => {
      const entry: Fields = { id, name: command.name };
      copyFields(entry, command, WORD_FIELDS);
      return entry;
    },
  );
}

/** `term.create`: its `words` and `domain` are stored only; the end check sees them (F05 FR-01). */
export function createTerm(
  command: TermCreateCommand,
  working: Working,
): HandlerResult {
  return create(
    working,
    'term',
    command,
    { kind: 'term', name: command.name, physicalName: command.physicalName },
    (id) => {
      const entry: Fields = { id, name: command.name };
      copyFields(entry, command, TERM_FIELDS);
      return entry;
    },
  );
}

/** `domain.create`: `dataType` is stored as the domain's `type`. */
export function createDomain(
  command: DomainCreateCommand,
  working: Working,
): HandlerResult {
  return create(
    working,
    'domain',
    command,
    { kind: 'domain', name: command.name },
    (id) => {
      const entry: Fields = { id, name: command.name, type: command.dataType };
      copyFields(entry, command, DOMAIN_FIELDS);
      return entry;
    },
  );
}

/** Whether a record has no own key; looks at one key at most. */
function isEmpty(record: object | undefined): boolean {
  if (record === undefined) return true;
  for (const key in record) if (Object.hasOwn(record, key)) return false;
  return true;
}

/**
 * `word.update`, `term.update` and `domain.update` (F05 FR-01): the entry
 * found among those that read, then a new object of it with `unset` first
 * and `set` next, every value replaced whole, in place of it. With nothing
 * to set or unset, nothing is owned or copied: the dictionary file of a
 * large dictionary is not serialized for no change.
 */
export function updateEntry(
  kind: DictionaryKind,
  command: { id: string; set?: object; unset?: readonly string[] },
  working: Working,
): HandlerResult {
  const found = findDictionaryEntry(working, kind, command.id);
  if (!found.ok) return found;
  if (isEmpty(command.set) && (command.unset ?? []).length === 0) {
    return { ok: true };
  }
  const entry = working.dictionaryEntry(kind, found.place) as Fields;
  const made: Fields = { ...entry }; // work-ok: the fields of one dictionary entry
  applyUpdate(made, command.set, command.unset);
  working.replaceDictionaryEntry(kind, found.place, made);
  return { ok: true };
}

/**
 * `word.delete`, `term.delete` and `domain.delete` (F05 FR-01, FR-02): the
 * entry out of its list, nothing else. What names it is left to the end
 * check (`R02`): no cascade.
 */
export function deleteEntry(
  kind: DictionaryKind,
  command: { id: string },
  working: Working,
): HandlerResult {
  const found = findDictionaryEntry(working, kind, command.id);
  if (!found.ok) return found;
  working.removeDictionaryEntry(kind, found.place);
  return { ok: true };
}
