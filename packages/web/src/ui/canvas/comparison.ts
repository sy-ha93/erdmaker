import { createContext } from 'react';
import type { Comparison } from '../../view/compare';

/**
 * The comparison on the canvas (F14). `Canvas` reads it once for its boxes:
 * a tab can hold a thousand of them, each of which would watch the store.
 */
export const ComparisonContext = createContext<Comparison | null>(null);
