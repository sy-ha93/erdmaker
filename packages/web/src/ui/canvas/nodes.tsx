import type { DiffChange } from '@erdmaker/core';
import type { Node, NodeProps } from '@xyflow/react';
import { memo, use, type CSSProperties } from 'react';
import type { Names } from '../../state/memory';
import { bodyHeight, keyMark } from '../../view/boxes';
import { CHANGE_MARK, CHANGE_TEXT } from '../../view/compare';
import { issueMarks } from '../../view/issue-target';
import { violationCount } from '../../view/naming';
import type { ViewNode } from '../../view/view';
import { headTextColor } from '../theme';
import { useApp } from '../store-context';
import { Connector } from './Connector';
import { ComparisonContext } from './comparison';
import { useTier } from './tier';

/** What a canvas node carries: the view's node and the names it was built with. */
export type CanvasNodeData = { node: ViewNode; names: Names };
export type CanvasNode = Node<CanvasNodeData>;

/** A subtype node's subtype ID: its view ID without `subtype:` (P-35). */
const subtypeIdOf = (node: ViewNode): string =>
  node.id.slice('subtype:'.length);

const useSelected = (id: string) =>
  useApp((state) => state.selection?.entity === id);

/** The entity's issues in words, or `undefined` with none (F11); a string, so a box draws again only when they change. */
const useIssueText = (id: string) =>
  useApp((state) =>
    state.loaded === null
      ? undefined
      : issueMarks(state.loaded).entities.get(id)?.text,
  );

/** How the entity differs in the comparison on screen (F14), if one is and it does. */
const useEntityMark = (id: string) => use(ComparisonContext)?.entities.get(id);

/** The mark of a box with issues (F11): `!` in the severity's badge colors, the counts its title. */
function IssueBadge({ entity }: { entity: string }) {
  const text = useIssueText(entity);
  if (text === undefined) return null;
  return (
    <span
      className={text.startsWith('오류') ? 'issue-mark error' : 'issue-mark'}
      data-testid={`node-${entity}-issues`}
      role="img"
      aria-label={text}
      title={text}
    >
      !
    </span>
  );
}

/**
 * The names of a box that do not follow the dictionary, marked while the
 * dictionary's tab is open (F13): always on, they would hide the issues' marks.
 */
function NamingBadge({ entity }: { entity: string }) {
  const count = useApp((state) =>
    state.leftTab !== 'dictionary' || state.loaded === null
      ? 0
      : violationCount(state.loaded.model, entity),
  );
  if (count === 0) return null;
  const text = `사전과 다른 이름 ${count}`;
  return (
    <span
      className="naming-mark"
      data-testid={`node-${entity}-naming`}
      role="img"
      aria-label={text}
      title={text}
    >
      {count}
    </span>
  );
}

/**
 * An entity box (FR-12): the head, then the rows with the PK line after the
 * primary key's. At tier `head` only the head's name over an empty body of
 * the same height, at `box` no text at all (FR-14).
 */
export const EntityNode = memo(function EntityNode({
  data,
  dragging,
}: NodeProps<CanvasNode>) {
  const { node } = data;
  const tier = useTier();
  const selected = useSelected(node.id);
  const mark = useEntityMark(node.id);
  const pkRows = node.rows.filter((row) => row.key.startsWith('PK')).length;
  const style =
    node.color === undefined
      ? undefined
      : ({
          '--head-color': node.color,
          '--head-text': headTextColor(node.color),
        } as CSSProperties);
  const box = (
    <div
      className="entity-box"
      data-testid={`node-${node.id}`}
      data-selected={selected}
      data-dragging={dragging === true ? 'true' : undefined}
      data-change={mark?.change}
      style={style}
    >
      <div className="entity-head" title={node.title}>
        {tier === 'box' ? null : (
          <>
            {mark !== undefined && (
              <span
                className={`change-mark ${mark.change}`}
                data-testid={`node-${node.id}-change`}
              >
                {CHANGE_MARK[mark.change]} {CHANGE_TEXT[mark.change]}
              </span>
            )}
            <span className="entity-title">{node.title}</span>
            {node.schema !== undefined && (
              <span className="entity-schema">{node.schema}</span>
            )}
            <NamingBadge entity={node.id} />
            <IssueBadge entity={node.id} />
          </>
        )}
      </div>
      {node.rows.length > 0 &&
        (tier === 'full' ? (
          <div className="entity-rows">
            {node.rows.slice(0, pkRows).map((row) => (
              <Row
                key={row.id}
                entity={node.id}
                row={row}
                change={mark?.attributes.get(row.id)}
              />
            ))}
            <div
              className={
                pkRows > 0 ? 'entity-divider' : 'entity-divider no-key'
              }
            />
            {node.rows.slice(pkRows).map((row) => (
              <Row
                key={row.id}
                entity={node.id}
                row={row}
                change={mark?.attributes.get(row.id)}
              />
            ))}
          </div>
        ) : (
          <div
            className="entity-body"
            style={{ height: bodyHeight(node.rows.length) }}
          />
        ))}
    </div>
  );
  return (
    <>
      {box}
      {selected && dragging !== true && <Connector entity={node.id} />}
    </>
  );
});

function Row({
  entity,
  row,
  change,
}: {
  entity: string;
  row: ViewNode['rows'][number];
  /** How it differs in the comparison (F14). */
  change?: DiffChange;
}) {
  const pk = row.key.startsWith('PK');
  return (
    <div
      className={pk ? 'entity-row-line pk' : 'entity-row-line'}
      data-testid={`node-${entity}-attr-${row.id}`}
      data-change={change}
    >
      {change !== undefined && (
        <span className="entity-row-change" title={CHANGE_TEXT[change]}>
          {CHANGE_MARK[change]}
        </span>
      )}
      <span className="entity-key">{keyMark(row.key)}</span>
      <span className="entity-name" title={row.name}>
        {row.name}
      </span>
      <span className="entity-type" title={row.type}>
        {row.type}
      </span>
    </div>
  );
}

/** An entity of another area tied to this one: a grey dashed head (decision 18). */
export const GhostNode = memo(function GhostNode({
  data,
}: NodeProps<CanvasNode>) {
  const { node, names } = data;
  const tier = useTier();
  const selected = useSelected(node.id);
  const change = useEntityMark(node.id)?.change;
  return (
    <>
      <div
        className={names === 'physical' ? 'ghost-box mono' : 'ghost-box'}
        data-testid={`ghost-${node.id}`}
        data-selected={selected}
        data-change={change}
        title={node.title}
      >
        {tier === 'box'
          ? null
          : change === undefined
            ? node.title
            : `${CHANGE_MARK[change]} ${node.title}`}
      </div>
      {selected && <Connector entity={node.id} />}
    </>
  );
});

/** A subtype's symbol: the circle, the X when exclusive, the underlines, the discriminator (FR-13, appendix E.6). */
export const SubtypeNode = memo(function SubtypeNode({
  data,
}: NodeProps<CanvasNode>) {
  const { node, names } = data;
  const tier = useTier();
  const shape = node.symbol;
  if (shape === undefined) return null;
  const at = (point: { x: number; y: number }) => ({
    x: point.x - node.x,
    y: point.y - node.y,
  });
  const center = at({ x: shape.circle.cx, y: shape.circle.cy });
  const label = at(shape.label);
  return (
    <svg
      className="subtype-symbol"
      data-testid={`subtype-${subtypeIdOf(node)}`}
      width={node.width}
      height={node.height}
    >
      <circle cx={center.x} cy={center.y} r={shape.circle.r} />
      {[...shape.cross, ...shape.underlines].map((line, k) => {
        const from = at(line.from);
        const to = at(line.to);
        return <line key={k} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />;
      })}
      {tier !== 'box' && node.title !== '' && (
        <text
          x={label.x}
          y={label.y}
          dominantBaseline="middle"
          className={names === 'physical' ? 'mono' : undefined}
        >
          {node.title}
        </text>
      )}
    </svg>
  );
});

export const nodeTypes = {
  entity: EntityNode,
  ghost: GhostNode,
  subtype: SubtypeNode,
};
