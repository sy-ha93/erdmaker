import type { ReadonlyModel } from '@erdmaker/core';
import { browserMeasure } from '../export/measure';
import { drawing, drawingBounds } from '../export/svg';
import { MODEL_ELEMENT } from '../export/viewer-file';
import type { Level, Names, TabDisplay } from '../state/memory';
import { ALL_TAB, defaultTab, isTab, tabDisplay } from '../state/tabs';
import { centerOn, MAX_ZOOM, MIN_ZOOM, tierOf } from '../state/viewport';
import { tabDraws } from '../view/filter';
import { neighbors } from '../view/focus';
import {
  attributeName,
  entityName,
  fitsNames,
  otherEntityName,
  type Entity,
} from '../view/names';
import { boxRows, keyMark } from '../view/boxes';
import { entityList, search, type Hit } from '../view/search';
import { areasInTreeOrder, treeOf } from '../view/tree';
import { colors } from '../ui/theme';
import { buildView, type CanvasView } from '../view/view';
import css from './viewer.css?inline';

/**
 * The exported viewer (F16): one page that reads the model inside it and
 * draws it with the app's own view functions. It only shows; it fetches and
 * stores nothing, and its place is in the address's hash.
 */

const model = JSON.parse(
  document.getElementById(MODEL_ELEMENT)!.textContent,
) as ReadonlyModel;
const measure = browserMeasure();
const entities = new Map<string, Entity>(
  model.entities.map(({ data }) => [data.id, data]),
);

const NAMES: readonly [Names, string][] = [
  ['logical', '논리명'],
  ['physical', '물리명'],
];
const LEVELS: readonly [Level, string][] = [
  ['entity', '엔터티'],
  ['key', '키'],
  ['attribute', '속성'],
];
const STEP = 1.2;
/** How far (px) a press moves before it is a pan and no longer a click. */
const PAN_FROM = 4;

/** An element with attributes and children; texts are texts, never markup. */
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string>,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  element.append(...children);
  return element;
}

function button(
  attributes: Record<string, string>,
  onClick: () => void,
  ...children: (Node | string)[]
): HTMLButtonElement {
  const element = el('button', { type: 'button', ...attributes }, ...children);
  element.addEventListener('click', onClick);
  return element;
}

let tab = defaultTab(model);
/** What the reader chose; until then each tab shows as its layout says. */
let chosen: TabDisplay = {};
let selected: string | null = null;
let view: CanvasView = { tab: null, nodes: [], edges: [] };
let place = { x: 0, y: 0, zoom: 1 };

const display = () => tabDisplay(model, tab, chosen);

const title = model.manifest?.data.name ?? 'erdmaker';
const names = el('div', {
  class: 'segment',
  role: 'group',
  'aria-label': '이름',
});
const levels = el('div', {
  class: 'segment',
  role: 'group',
  'aria-label': '표시 수준',
});
const tree = el('nav', { class: 'tree', 'aria-label': '주제영역' });
const query = el('input', {
  type: 'search',
  class: 'query',
  placeholder: '엔터티·속성 검색',
  'aria-label': '엔터티·속성 검색',
  'data-testid': 'viewer-search',
});
const list = el('div', { class: 'list', 'data-testid': 'viewer-list' });
const stage = el('main', { class: 'stage', 'data-testid': 'viewer-stage' });
const details = el('aside', {
  class: 'details',
  'aria-label': '엔터티',
  'data-testid': 'viewer-details',
});

for (const [name, value] of Object.entries(colors)) {
  const token = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  document.documentElement.style.setProperty(`--${token}`, value);
}
const style = el('style', {}, css);
document.head.append(style);
document.body.append(
  el(
    'header',
    { class: 'bar' },
    el('h1', { title }, title),
    names,
    levels,
    el(
      'div',
      { class: 'zoom' },
      button(
        { 'aria-label': '축소', title: '축소' },
        () => zoomBy(1 / STEP),
        '−',
      ),
      button({ 'aria-label': '확대', title: '확대' }, () => zoomBy(STEP), '+'),
      button({ 'data-testid': 'viewer-fit' }, () => fit(), '화면 맞춤'),
    ),
  ),
  el(
    'div',
    { class: 'body' },
    el('section', { class: 'left' }, tree, query, list),
    stage,
    details,
  ),
);

const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
const world = document.createElementNS('http://www.w3.org/2000/svg', 'g');
svg.append(world);
stage.append(svg);

/** Puts the drawing where `place` says, at the detail the zoom shows on the app's canvas. */
function applyPlace(): void {
  world.setAttribute(
    'transform',
    `translate(${place.x} ${place.y}) scale(${place.zoom})`,
  );
  const tier = tierOf(place.zoom);
  if (svg.dataset.tier !== tier) svg.dataset.tier = tier;
}

const clampZoom = (zoom: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** Zooms with the point (`x`, `y`) of the stage staying where it is. */
function zoomAt(x: number, y: number, factor: number): void {
  const zoom = clampZoom(place.zoom * factor);
  const by = zoom / place.zoom;
  place = { x: x - (x - place.x) * by, y: y - (y - place.y) * by, zoom };
  applyPlace();
}

const zoomBy = (factor: number) =>
  zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, factor);

function fit(): void {
  const bounds = drawingBounds(view, measure);
  if (bounds === undefined) return;
  const zoom = clampZoom(
    Math.min(
      stage.clientWidth / bounds.width,
      stage.clientHeight / bounds.height,
      1,
    ),
  );
  place = centerOn(bounds, zoom, stage.clientWidth, stage.clientHeight);
  applyPlace();
}

function draw(): void {
  const { names: shown, level } = display();
  view = buildView(model, { tab, names: shown, level, filter: undefined });
  world.innerHTML = drawing(view, shown, measure);
  stage.classList.toggle('empty', view.nodes.length === 0);
  drawSegments();
  drawTree();
  drawList();
  drawSelection();
}

function drawSegments(): void {
  const now = display();
  const segment = <T extends string>(
    into: HTMLElement,
    kind: string,
    choices: readonly [T, string][],
    value: T,
    choose: (value: T) => void,
  ) => {
    const focused = into.contains(document.activeElement);
    into.replaceChildren(
      ...choices.map(([key, label]) =>
        button(
          {
            'aria-pressed': String(key === value),
            'data-testid': `viewer-${kind}-${key}`,
          },
          () => choose(key),
          label,
        ),
      ),
    );
    if (focused) {
      into.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    }
  };
  segment(names, 'names', NAMES, now.names, (value) => {
    chosen = { ...chosen, names: value };
    draw();
  });
  segment(levels, 'level', LEVELS, now.level, (value) => {
    chosen = { ...chosen, level: value };
    draw();
  });
}

function drawTree(): void {
  const { all, groups } = treeOf(model, undefined);
  const row = (id: string, label: string, count: number) =>
    button(
      {
        class: 'row',
        'aria-current': String(id === tab),
        'data-testid': `viewer-area-${id === ALL_TAB ? 'all' : id}`,
      },
      () => openTab(id),
      el('span', { class: 'grow' }, label),
      el('span', { class: 'minor' }, String(count)),
    );
  const focused = tree.contains(document.activeElement);
  tree.replaceChildren(
    row(ALL_TAB, '전체', all),
    ...groups.flatMap(({ id, name, areas }) => [
      // One lot of areas with no group needs no heading.
      ...(id === null && groups.length === 1
        ? []
        : [el('div', { class: 'group' }, name)]),
      ...areas.map((area) => row(area.id, area.name, area.count)),
    ]),
  );
  if (focused)
    tree.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
}

function drawList(): void {
  const shown = display().names;
  const found = search(model, query.value, shown, undefined);
  const hits: readonly Hit[] =
    found?.hits ?? entityList(model, shown, undefined);
  list.replaceChildren(
    ...hits.map((hit) =>
      button(
        {
          class: 'row',
          'aria-current': String(
            hit.kind === 'entity' && hit.entity === selected,
          ),
          'data-testid':
            hit.kind === 'entity'
              ? `viewer-entity-${hit.entity}`
              : `viewer-attribute-${hit.entity}-${hit.attribute}`,
        },
        () => reveal(hit.entity),
        el('span', { class: 'grow' }, hit.name),
        el(
          'span',
          { class: 'minor' },
          hit.kind === 'entity' ? (hit.other ?? '') : hit.entityName,
        ),
      ),
    ),
    ...(found !== undefined && found.more > 0
      ? [el('p', { class: 'minor' }, `외 ${found.more}건`)]
      : []),
    ...(hits.length === 0
      ? [el('p', { class: 'minor' }, '찾은 것이 없습니다.')]
      : []),
  );
}

/** Marks the chosen entity, dims what is not tied to it, and tells about it. */
function drawSelection(): void {
  const near = neighbors(view.nodes, view.edges, selected);
  for (const node of world.querySelectorAll<SVGElement>('[data-node]')) {
    const id = node.dataset.node!;
    node.classList.toggle('chosen', id === selected);
    node.classList.toggle('dim', near !== null && !near.has(id));
  }
  for (const line of world.querySelectorAll<SVGElement>('[data-parent]')) {
    const { parent, child } = line.dataset;
    const its = parent === selected || child === selected;
    line.classList.toggle('chosen', near !== null && its);
    line.classList.toggle(
      'dim',
      near !== null &&
        !its &&
        // A subtype's lines go through its symbol.
        !(
          near.has(parent!) &&
          near.has(child!) &&
          `${parent} ${child}`.includes('subtype:')
        ),
    );
  }
  drawDetails();
  const hash = `#${encodeURIComponent(tab)}${selected === null ? '' : `/${encodeURIComponent(selected)}`}`;
  if (location.hash !== hash) {
    try {
      history.replaceState(null, '', hash);
    } catch {
      // Some browsers refuse it for a file; the page works without.
    }
  }
}

function drawDetails(): void {
  const entity = selected === null ? undefined : entities.get(selected);
  details.hidden = entity === undefined;
  if (entity === undefined) return;
  const shown = display().names;
  const other = otherEntityName(entity, shown);
  const areas = areasInTreeOrder(model).filter((area) =>
    area.entities.includes(entity.id),
  );
  const nullable = new Map(
    entity.attributes.map((attribute) => [attribute.id, attribute]),
  );
  const link = (id: string) => {
    const target = entities.get(id);
    return button(
      { class: 'link' },
      () => reveal(id),
      target === undefined ? id : entityName(target, shown),
    );
  };
  const ties = model.relationships
    .map(({ data }) => data)
    .filter(
      (data) =>
        fitsNames(data.scope, shown) &&
        (data.parent === entity.id || data.child === entity.id),
    );
  details.replaceChildren(
    el(
      'div',
      { class: 'details-head' },
      el('h2', {}, entityName(entity, shown)),
      button(
        { 'aria-label': '닫기', title: '닫기', 'data-testid': 'viewer-close' },
        () => choose(null),
        '×',
      ),
    ),
    el(
      'p',
      { class: 'minor' },
      [other, entity.physical?.schema, ...areas.map((area) => area.name)]
        .filter((part) => part !== undefined)
        .join(' · '),
    ),
    ...(entity.definition === undefined
      ? []
      : [el('p', { class: 'definition' }, entity.definition)]),
    el(
      'table',
      {},
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          ...['키', '이름', '타입', 'NN'].map((text) =>
            el('th', { scope: 'col' }, text),
          ),
        ),
      ),
      el(
        'tbody',
        {},
        ...boxRows(model, entity, shown, 'attribute').map((row) => {
          const attribute = nullable.get(row.id)!;
          const second = attributeName(
            attribute,
            shown === 'logical' ? 'physical' : 'logical',
          );
          return el(
            'tr',
            {},
            el(
              'td',
              { class: row.key.startsWith('PK') ? 'pk' : 'fk' },
              keyMark(row.key),
            ),
            el(
              'td',
              {},
              row.name,
              ...(fitsNames(
                attribute.scope ?? entity.scope,
                shown === 'logical' ? 'physical' : 'logical',
              )
                ? [el('div', { class: 'minor' }, second)]
                : []),
              ...(attribute.definition === undefined
                ? []
                : [el('div', { class: 'minor' }, attribute.definition)]),
            ),
            el('td', {}, row.type),
            el(
              'td',
              {},
              attribute.nullable === false || row.key.startsWith('PK')
                ? '✓'
                : '',
            ),
          );
        }),
      ),
    ),
    ...(ties.length === 0
      ? []
      : [
          el('h3', {}, '관계'),
          ...ties.map((data) =>
            el(
              'div',
              { class: 'tie' },
              link(data.parent),
              data.kind === 'many-to-many' ? ' ↔ ' : ' → ',
              link(data.child),
              ...(data.name === undefined
                ? []
                : [el('span', { class: 'minor' }, ` ${data.name}`)]),
            ),
          ),
        ]),
  );
}

function openTab(next: string): void {
  tab = next;
  if (
    selected !== null &&
    !tabDraws(model, tab, display().names, undefined, selected)
  ) {
    selected = null;
  }
  draw();
  fit();
}

function choose(entity: string | null): void {
  selected = entity;
  drawList();
  drawSelection();
}

/** Chooses an entity and brings it to the middle, in a tab that has it as its own. */
function reveal(id: string): void {
  const entity = entities.get(id);
  if (entity === undefined) return;
  const own = (area: string) =>
    model.subjectAreas.some(
      ({ data }) => data.id === area && data.entities.includes(id),
    );
  if (tab !== ALL_TAB && !own(tab)) {
    tab = areasInTreeOrder(model).find((area) => own(area.id))?.id ?? ALL_TAB;
  }
  if (!fitsNames(entity.scope, display().names)) {
    chosen = {
      ...chosen,
      names: display().names === 'logical' ? 'physical' : 'logical',
    };
  }
  selected = id;
  draw();
  const box = view.nodes.find((node) => node.id === id);
  if (box === undefined) return;
  // After the details are open: they narrow the stage.
  place = centerOn(box, 1, stage.clientWidth, stage.clientHeight);
  applyPlace();
}

/** Opens what the address names, if the model has it. */
function readHash(hash: string): void {
  let parts: string[];
  try {
    parts = hash.slice(1).split('/').map(decodeURIComponent);
  } catch {
    return;
  }
  const [area, entity] = parts;
  if (area === '' || !isTab(model, area)) return;
  if (area !== tab) openTab(area);
  if (entity === undefined) {
    if (selected !== null) choose(null);
  } else if (entity !== selected) {
    const inView = () => view.nodes.find(({ id }) => id === entity);
    const known = entities.get(entity);
    let drawn = known && inView();
    if (known && !drawn && !fitsNames(known.scope, display().names)) {
      // The link was made with the other names on.
      const before = chosen;
      chosen = {
        ...chosen,
        names: display().names === 'logical' ? 'physical' : 'logical',
      };
      draw();
      drawn = inView();
      if (!drawn) {
        chosen = before;
        draw();
      }
    }
    // One of another area stands here too: the link was made on this tab.
    if (drawn) {
      choose(entity);
      place = centerOn(drawn, 1, stage.clientWidth, stage.clientHeight);
      applyPlace();
    } else reveal(entity);
  }
}

query.addEventListener('input', drawList);
query.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.isComposing) return;
  const first = search(model, query.value, display().names, undefined)?.hits[0];
  if (first !== undefined) reveal(first.entity);
});
window.addEventListener('hashchange', () => readHash(location.hash));
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && selected !== null) choose(null);
});

stage.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    const { left, top } = stage.getBoundingClientRect();
    const lines = event.deltaMode === 1 ? 20 : 1;
    const by = Math.max(-100, Math.min(100, event.deltaY * lines));
    zoomAt(event.clientX - left, event.clientY - top, Math.exp(-by * 0.003));
  },
  { passive: false },
);

// One pointer pans, two zoom; a press that hardly moved chooses.
const pressed = new Map<number, { x: number; y: number }>();
let moved = 0;
stage.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  if (pressed.size === 0) moved = 0;
  pressed.set(event.pointerId, { x: event.clientX, y: event.clientY });
});
stage.addEventListener('pointermove', (event) => {
  const last = pressed.get(event.pointerId);
  if (last === undefined) return;
  if (event.buttons === 0) {
    // Let go where the page was not told.
    pressed.delete(event.pointerId);
    return;
  }
  const now = { x: event.clientX, y: event.clientY };
  moved += Math.hypot(now.x - last.x, now.y - last.y);
  if (moved < PAN_FROM) return;
  // Only now: a captured press would click the stage and not the box.
  stage.setPointerCapture(event.pointerId);
  const other = [...pressed].find(([id]) => id !== event.pointerId)?.[1];
  pressed.set(event.pointerId, now);
  if (other === undefined) {
    place = {
      ...place,
      x: place.x + now.x - last.x,
      y: place.y + now.y - last.y,
    };
    applyPlace();
    return;
  }
  const { left, top } = stage.getBoundingClientRect();
  const before = Math.hypot(last.x - other.x, last.y - other.y);
  const after = Math.hypot(now.x - other.x, now.y - other.y);
  if (before > 0 && after > 0) {
    zoomAt(other.x - left, other.y - top, after / before);
  }
});
for (const end of ['pointerup', 'pointercancel'] as const) {
  // On the window: a press may end outside the stage before it is captured.
  window.addEventListener(end, (event) => pressed.delete(event.pointerId));
}
stage.addEventListener('click', (event) => {
  if (moved >= PAN_FROM) return;
  const node = (event.target as Element).closest<SVGElement>('[data-node]');
  const id = node?.dataset.node;
  choose(id !== undefined && entities.has(id) ? id : null);
});

document.documentElement.lang = 'ko';
// Read first: drawing writes the address of what it shows.
const asked = location.hash;
draw();
fit();
readHash(asked);
