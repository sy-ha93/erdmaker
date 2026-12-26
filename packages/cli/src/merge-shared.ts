import { isDeepStrictEqual } from 'node:util';
import type { Model, ReadonlyModel } from '@erdmaker/core';

type Data = Record<string, unknown>;

/** What a model makes of the dictionaries: its merged model, and what it knows of before. */
export interface SharedPart {
  model: Model;
  base: ReadonlyModel | undefined;
  /** The dictionary files it has in any version. */
  its: ReadonlySet<string>;
}

const entriesOf = (data: unknown, list: string): { id: string }[] =>
  ((data as Data | undefined)?.[list] as { id: string }[] | undefined) ?? [];
const LISTS = ['words', 'terms', 'domains'] as const;

/**
 * Makes each dictionary several models share one file: the entries by id, an
 * empty list as none. Where they differ, as the models say that had the entry
 * before: only they can tell a move from a removal and something new. Returns
 * the files on which those differ too; the parts get the file otherwise.
 */
export function sharedAlike(parts: readonly SharedPart[]): Set<string> {
  const unlike = new Set<string>();
  const knows = parts.map(
    ({ base }) =>
      new Set(
        (base?.dictionaries ?? []).flatMap(({ data }) =>
          LISTS.flatMap((list) =>
            entriesOf(data, list).map(({ id }) => `${list}:${id}`),
          ),
        ),
      ),
  );
  const has = parts.map(
    ({ model }) =>
      new Map<string, unknown>(
        model.dictionaries.map(({ file, data }) => [file, data]),
      ),
  );
  const files = new Set(
    parts.flatMap(({ its }, n) => [...its, ...has[n]!.keys()]),
  );
  for (const file of files) {
    const those = parts.flatMap(({ its }, n) =>
      its.has(file) || has[n]!.has(file) ? [n] : [],
    );
    const made = those.map((n) => has[n]!.get(file));
    if (made.every((one) => isDeepStrictEqual(one, made[0]))) continue;
    const data: Data = {};
    let settled = true;
    for (const list of LISTS) {
      const maps = made.map(
        (one) => new Map(entriesOf(one, list).map((item) => [item.id, item])),
      );
      const found: unknown[] = [];
      for (const id of new Set(maps.flatMap((map) => [...map.keys()]))) {
        const values = maps.map((map) => map.get(id));
        const known = values.filter((_, at) =>
          knows[those[at]!]!.has(`${list}:${id}`),
        );
        const say = values.every((one) => isDeepStrictEqual(one, values[0]))
          ? values
          : known;
        if (
          say.length === 0 ||
          !say.every((one) => isDeepStrictEqual(one, say[0]))
        ) {
          settled = false;
        } else if (say[0] !== undefined) found.push(say[0]);
      }
      if (found.length > 0) data[list] = found;
    }
    const exts = made.flatMap((one) =>
      one === undefined ? [] : [(one as Data).ext],
    );
    if (!settled || !exts.every((one) => isDeepStrictEqual(one, exts[0]))) {
      unlike.add(file);
      continue;
    }
    if (exts[0] !== undefined) data.ext = exts[0];
    // One of them took the last away, and the file.
    const gone = Object.keys(data).length === 0 && made.includes(undefined);
    for (const n of those) {
      const { model } = parts[n]!;
      const at = model.dictionaries.findIndex((one) => one.file === file);
      const item = { file, data } as unknown as Model['dictionaries'][number];
      if (gone) {
        if (at >= 0) model.dictionaries.splice(at, 1);
      } else if (at >= 0) model.dictionaries[at] = item;
      else model.dictionaries.push(item);
    }
  }
  return unlike;
}

/** The files each entry is in. */
function placesOf(models: readonly ReadonlyModel[]): Map<string, Set<string>> {
  const places = new Map<string, Set<string>>();
  for (const { file, data } of models.flatMap((one) => one.dictionaries)) {
    for (const list of LISTS) {
      for (const { id } of entriesOf(data, list)) {
        const key = `${list.slice(0, -1)} ${id}`;
        places.set(key, (places.get(key) ?? new Set()).add(file));
      }
    }
  }
  return places;
}

/**
 * What was in a shared dictionary and is in no merged model, though both
 * versions have it: moved into one model here and into another there, so that
 * to each of the two it looks removed.
 */
export function lostByBoth(
  parts: readonly {
    base: ReadonlyModel | undefined;
    ours: ReadonlyModel;
    theirs: ReadonlyModel;
    merged: ReadonlyModel;
  }[],
): string[] {
  const before = placesOf(parts.flatMap(({ base }) => (base ? [base] : [])));
  const ours = placesOf(parts.map((one) => one.ours));
  const theirs = placesOf(parts.map((one) => one.theirs));
  const now = placesOf(parts.map(({ merged }) => merged));
  const users = new Map<string, number>();
  for (const { base } of parts) {
    for (const { file } of base?.dictionaries ?? []) {
      users.set(file, (users.get(file) ?? 0) + 1);
    }
  }
  return [...before].flatMap(([key, was]) => {
    const moved = (places: Map<string, Set<string>>) =>
      [...(places.get(key) ?? [])].some((file) => !was.has(file));
    const shared = [...was].some((file) => (users.get(file) ?? 0) > 1);
    return shared && !now.has(key) && moved(ours) && moved(theirs) ? [key] : [];
  });
}
