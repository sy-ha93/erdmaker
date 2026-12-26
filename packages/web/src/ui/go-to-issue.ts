import type { IssueTarget } from '../view/issue-target';
import { useApp } from './store-context';

/** Goes to what a problem is about: its tab, line or box on the canvas (F11). */
export function useGoToIssue(): (target: IssueTarget) => void {
  const revealEntity = useApp((state) => state.revealEntity);
  const revealRelationship = useApp((state) => state.revealRelationship);
  const openTab = useApp((state) => state.openTab);
  const openDictionary = useApp((state) => state.openDictionary);
  return (target) => {
    if (target.kind === 'tab') openTab(target.id);
    else if (target.kind === 'relationship') revealRelationship(target.id);
    else if (target.kind === 'domain') {
      openDictionary('domain', { id: target.id });
    } else revealEntity(target.id, { attribute: target.attribute });
  };
}
