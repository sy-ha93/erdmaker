import { useViewportStore } from '@xyflow/react';
import { tierOf, type Tier } from '../../state/viewport';

const tierOfStore = (state: { transform: [number, number, number] }) =>
  tierOf(state.transform[2]);

/** The canvas's tier; a component renders again only when the tier changes (FR-14). */
export const useTier = (): Tier => useViewportStore(tierOfStore);
