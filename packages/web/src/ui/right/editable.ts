import type { AppState } from '../../state/store';

/**
 * Whether the screen takes edits now (decision 25), as the state shows it:
 * a model ready, no switch under way, the folder not lost, write permission
 * not `denied` (nor no folder), no dialog asking and no comparison shown (F14). The edit session
 * checks the same again when the command runs.
 */
export const canEdit = (state: AppState): boolean =>
  state.status === 'ready' &&
  state.switching === null &&
  !state.folderLost &&
  state.compare === null &&
  (state.edit.permission === 'granted' || state.edit.permission === 'prompt') &&
  state.dialog === null;
