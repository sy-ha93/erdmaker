/** What a working-state helper did with the cells of a list or an index. */
export type WorkKind = 'copy' | 'scan' | 'index-build';

/**
 * The work of relationships and subtypes (F04 plan decision 3), counted
 * apart from the three kinds of F03 so the F03 work-count tests keep their
 * numbers: building the link index, keeping it up to date, the cells one
 * reconcile looks at, the candidates the queue compares, a step of a source
 * chain walked for its root, and counting the attributes for the end guard.
 * A link kind is never reported with no cell: the F03 work-count tests sum
 * the calls of every kind they get, so a zero-cell call on a model without
 * links would change their numbers (`testing/link-work.ts` checks this).
 */
export type LinkWorkKind =
  'link-index' | 'link-update' | 'reconcile' | 'queue' | 'root' | 'guard-count';

/**
 * The work of the dictionary (F05 plan decision 6), counted apart from the
 * kinds of F03 and F04 for the same reason: the entries a command's target
 * index looked at, the entries and word cells the index of the queries
 * took in, the map lookups of decomposition and of choosing a basis, the
 * positions a candidate walk stepped on, and the lookups and moves of
 * following a physical name. Never reported with no cell
 * (`testing/dictionary-work.ts` checks this).
 */
export type DictionaryWorkKind =
  | 'dictionary-target'
  | 'dictionary-index'
  | 'dictionary-lookup'
  | 'dictionary-walk'
  | 'dictionary-follow';

/**
 * The work of a DDL export (F06 plan decision 5), counted apart from the
 * kinds of F03 to F05 for the same reason: the objects of the model it read
 * (entities, attributes, the attributes of keys, links and the attributes
 * they move), the lookups in a name space, the issues it gave, and the code
 * units of the pieces of text it put out. Never reported with no cell
 * (`testing/ddl-work.ts` checks this).
 */
export type DdlWorkKind = 'ddl-object' | 'ddl-name' | 'ddl-issue' | 'ddl-text';

/**
 * Where the working-state helpers report the cells they copied, scanned or
 * indexed (plan decision 9). Does nothing: a test replaces this module to
 * count the work of a batch, so a list copied once per sub-command shows
 * as quadratic work without timing anything.
 */
export function noteWork(kind: DdlWorkKind, entries: number): void;
export function noteWork(kind: DictionaryWorkKind, entries: number): void;
export function noteWork(kind: LinkWorkKind, entries: number): void;
// The F03 signature stays last: the F03 tests read the kinds of the mocked
// calls through it (`Parameters` takes the last overload).
export function noteWork(kind: WorkKind, entries: number): void;
export function noteWork(
  kind: WorkKind | LinkWorkKind | DictionaryWorkKind | DdlWorkKind,
  entries: number,
): void {
  void kind;
  void entries;
}
