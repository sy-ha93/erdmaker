import type { DiffChange } from '@erdmaker/core';
import { useViewportStore, ViewportPortal } from '@xyflow/react';
import { memo, useMemo } from 'react';
import type { Tier } from '../../state/viewport';
import { CHANGE_MARK, comparisonOf } from '../../view/compare';
import { nearLine } from '../../view/focus';
import { lineMiddle } from '../../view/hit';
import { issueMarks } from '../../view/issue-target';
import {
  lineBounds,
  overlaps,
  screenTiles,
  tileBounds,
  tileKey,
  tilesOfKey,
} from '../../view/cull';
import type { Point } from '../../view/routes';
import type { ViewEdge } from '../../view/view';
import { useApp } from '../store-context';
import { useTier } from './tier';

/** The dash of a non-identifying line: 6 on, 4 off (FR-13). */
const DASH = '6 4';

const pointText = (point: Point) => `${point.x} ${point.y}`;
const polyline = (points: readonly Point[]) =>
  `M${points.map(pointText).join('L')}`;

/** The key of the tiles the screen covers; it changes only when the screen crosses a tile line. */
const tileKeyOf = (state: {
  transform: [number, number, number];
  width: number;
  height: number;
}) =>
  tileKey(
    screenTiles(
      {
        x: state.transform[0],
        y: state.transform[1],
        zoom: state.transform[2],
      },
      state.width,
      state.height,
    ),
  );

/** The `data-testid` of a line: `edge-<id>`, or `subtype-link-<subtype>-<member | super>`. */
export const lineTestId = (edge: ViewEdge): string =>
  edge.kind === 'subtype'
    ? `subtype-link-${edge.id.replace(':', '-')}`
    : `edge-${edge.id}`;

/**
 * One line (FR-13): at tier `full` a non-identifying line is one dashed
 * `<path>` per segment, its dashes carried on by `stroke-dashoffset`, any
 * other one `<path>`, and each end's marks one more `<path>`; at `head` and
 * `box` one solid `<path>` and no marks (FR-14).
 */
const Line = memo(function Line({
  edge,
  tier,
  highlighted,
  dimmed,
  issue,
  change,
}: {
  edge: ViewEdge;
  tier: Tier;
  highlighted: boolean;
  dimmed: boolean;
  /** The worse kind of its issues (F11). */
  issue: 'error' | 'warning' | undefined;
  /** How it differs in the comparison (F14). */
  change: DiffChange | undefined;
}) {
  const className = [
    'edge',
    ...(highlighted ? ['highlighted'] : dimmed ? ['dimmed'] : []),
    ...(issue === undefined ? [] : [`has-${issue}`]),
    ...(change === undefined ? [] : [`is-${change}`]),
  ].join(' ');
  if (tier !== 'full') {
    return (
      <g data-testid={lineTestId(edge)} className={className}>
        <path d={polyline(edge.points)} />
        {tier === 'head' && change !== undefined && (
          <LineSign
            at={lineMiddle(edge.points)}
            text={CHANGE_MARK[change]}
            testId="edge-change"
          />
        )}
      </g>
    );
  }
  const segments = edge.dashed
    ? edge.points
        .slice(1)
        .map((to, k) => (
          <path
            key={k}
            d={`M${pointText(edge.points[k])}L${pointText(to)}`}
            strokeDasharray={DASH}
            strokeDashoffset={edge.dashOffsets[k]}
          />
        ))
    : [<path key="line" d={polyline(edge.points)} />];
  const markers = edge.markers;
  return (
    <g data-testid={lineTestId(edge)} className={className}>
      {segments}
      {markers?.ends.map(
        (d, end) => d !== '' && <path key={end} className="edge-mark" d={d} />,
      )}
      {markers?.count !== undefined && (
        <text
          className="edge-count"
          x={markers.count.x}
          y={markers.count.y}
          textAnchor="middle"
          dominantBaseline="middle"
        >
          {markers.count.text}
        </text>
      )}
      {change !== undefined ? (
        <LineSign
          at={lineMiddle(edge.points)}
          text={CHANGE_MARK[change]}
          testId="edge-change"
        />
      ) : (
        issue !== undefined && (
          <LineSign at={lineMiddle(edge.points)} text="!" testId="edge-issue" />
        )
      )}
    </g>
  );
});

/** `!` on a line with issues (F11), or how it changed (F14): not told by its color alone. */
const LineSign = ({
  at,
  text,
  testId,
}: {
  at: Point;
  text: string;
  testId: string;
}) => (
  <g className="edge-issue" data-testid={testId}>
    <circle cx={at.x} cy={at.y} r={8} />
    <text x={at.x} y={at.y} textAnchor="middle" dominantBaseline="central">
      {text}
    </text>
  </g>
);

/**
 * The relationship and subtype lines (decision 27, FR-14, appendix E.7):
 * one `<svg>` in the viewport, under the boxes. A line is drawn when the
 * rectangle around its points, grown by 40, meets the screen widened out to
 * the tile lines, so lines whose ends are both off screen are still drawn.
 * The layer follows the viewport only through the tile key and the tier.
 */
export function RelationshipLayer({
  edges,
  near = null,
}: {
  edges: readonly ViewEdge[];
  /** What stays bright around the chosen entity or relationship; `null` dims nothing. */
  near?: ReadonlySet<string> | null;
}) {
  const key = useViewportStore(tileKeyOf);
  const tier = useTier();
  const selected = useApp((state) => state.selection?.entity ?? null);
  const relationship = useApp((state) => state.relationship);
  const issues = useApp((state) =>
    state.loaded === null ? null : issueMarks(state.loaded).relationships,
  );
  const changes = useApp((state) => comparisonOf(state)?.relationships);
  const bounded = useMemo(
    () => edges.map((edge) => ({ edge, bounds: lineBounds(edge.points) })),
    [edges],
  );
  const shown = useMemo(() => {
    const screen = tileBounds(tilesOfKey(key));
    return bounded
      .filter((item) => overlaps(item.bounds, screen))
      .map((item) => item.edge);
  }, [bounded, key]);
  return (
    <ViewportPortal>
      <svg className="relationships" data-testid="relationships">
        {shown.map((edge) => (
          <Line
            key={edge.key}
            edge={edge}
            tier={tier}
            highlighted={
              edge.kind !== 'subtype' && edge.id === relationship
                ? true
                : selected !== null &&
                  (edge.parent === selected || edge.child === selected)
            }
            dimmed={
              near !== null &&
              (selected !== null
                ? !nearLine(edge, near, selected)
                : edge.id !== relationship)
            }
            issue={
              edge.kind === 'subtype'
                ? undefined
                : issues?.get(edge.id)?.severity
            }
            change={edge.kind === 'subtype' ? undefined : changes?.get(edge.id)}
          />
        ))}
      </svg>
    </ViewportPortal>
  );
}
