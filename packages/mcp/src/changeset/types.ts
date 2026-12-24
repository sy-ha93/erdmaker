/** An attribute a run made by migration, with where it came from (FR-04). */
export interface GeneratedAttribute {
  entity: string;
  attribute: string;
  relationship: string;
  parentAttribute: string;
}

/** A key the core made on its own in a run (FR-04). */
export interface GeneratedKey {
  entity: string;
  key: string;
  kind: string;
}

/** A key whose whole attribute list a command replaces, as it was then (FR-04). */
export interface ExpectedKey {
  entity: string;
  key: string;
  kind: string;
  attributes: string[];
}

/** Who wrote a changeset. Every key is optional (FR-03). */
export interface ChangesetAuthor {
  tool?: string;
  toolVersion?: string;
  client?: string;
  clientVersion?: string;
}

/**
 * A changeset file's content (FR-03). Its id is its file name, not a key.
 * The keys are in the order a written file has them.
 */
export interface Changeset {
  version: 1;
  model: string;
  title?: string;
  description?: string;
  createdAt: string;
  updatedAt?: string;
  author?: ChangesetAuthor;
  commands: Record<string, unknown>[];
  generated?: GeneratedAttribute[];
  generatedKeys?: GeneratedKey[];
  expectedKeys?: ExpectedKey[];
  ext?: Record<string, unknown>;
}
