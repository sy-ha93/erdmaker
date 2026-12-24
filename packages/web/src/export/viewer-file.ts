import type { ReadonlyModel } from '@erdmaker/core';
import { escapeText } from './svg';

/** The build's file with the viewer's program (`build/viewer.ts`). */
export const VIEWER_FILE = 'viewer.js';

/** The element of the page that holds the model. */
export const MODEL_ELEMENT = 'erdmaker-model';

/**
 * What the viewer needs of a model: no notes, no words and terms, no
 * extensions, no file names or folders. The file is made to be handed out.
 */
export function viewerModel(model: ReadonlyModel): unknown {
  const without = <T extends object>(item: T, ...keys: string[]) =>
    Object.fromEntries(
      Object.entries(item).filter(([key]) => !keys.includes(key)),
    );
  const plain = (items: readonly { readonly data: object }[]) =>
    items.map(({ data }) => ({ data: without(data, 'note', 'ext') }));
  return {
    manifest:
      model.manifest === undefined
        ? undefined
        : { data: without(model.manifest.data, 'dictionaries', 'ext') },
    entities: model.entities.map(({ data }) => ({
      data: {
        ...without(data, 'note', 'ext'),
        attributes: data.attributes.map((attribute) =>
          without(attribute, 'note', 'ext'),
        ),
        ...(data.keys && { keys: data.keys.map((key) => without(key, 'ext')) }),
      },
    })),
    relationships: plain(model.relationships),
    subtypes: plain(model.subtypes),
    subjectAreas: plain(model.subjectAreas),
    layouts: plain(model.layouts),
    dictionaries: model.dictionaries.map(({ data }) => ({
      data: {
        domains: data.domains?.map((domain) => without(domain, 'note', 'ext')),
      },
    })),
  };
}

/** The viewer as one page (F16): the model and the program inside, nothing fetched. */
export function viewerPage(model: ReadonlyModel, program: string): string {
  const name = model.manifest?.data.name ?? 'erdmaker';
  // `<` ends a script element early in either text, so neither holds one that could.
  const data = JSON.stringify(viewerModel(model)).replace(/</g, '\\u003c');
  const code = program
    .replace(/<\/(script)/gi, '<\\/$1')
    .replace(/<!--/g, '\\x3C!--');
  return (
    '<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    // Whatever a model holds, the page reaches nothing outside itself.
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">\n` +
    `<title>${escapeText(name)} · ERD</title>\n</head>\n<body>\n` +
    `<script type="application/json" id="${MODEL_ELEMENT}">${data}</script>\n` +
    `<script>${code}</script>\n</body>\n</html>\n`
  );
}
