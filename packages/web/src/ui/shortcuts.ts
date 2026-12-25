import { useEffect } from 'react';
import { deleteRelationshipCommand } from '../view/relationship-edit';
import { canEdit } from './right/editable';
import { useAppStore } from './store-context';

/** A modal dialog is open: the keys are its own (F10 FR-16, the focus stays in it). */
export const modalOpen = (): boolean =>
  document.querySelector('[role="dialog"][aria-modal="true"]') !== null;

/** The focus is where keys are text: the browser's own keys, not the app's (FR-08). */
export const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** React Flow's panels in the canvas: the minimap, the legend, the zoom buttons. */
const PANEL = '.react-flow__panel';

/**
 * The focus is on the canvas (F10 FR-10): a box (React Flow's node, or
 * something in it) or the canvas itself, where a press on the pane puts it.
 * Not the buttons React Flow's panels hold inside it (zoom, legend), nor the
 * canvas itself when the last press was on a panel's body (the minimap, the
 * legend's list): the browser gives the focus to the canvas there too.
 */
const onCanvas = (
  target: EventTarget | null,
  pressedPanel: boolean,
): boolean => {
  if (!(target instanceof Element)) return false;
  const canvas = target.closest('[data-testid="canvas"]');
  if (canvas === null) return false;
  if (target === canvas) return !pressedPanel;
  const node = target.closest('.react-flow__node');
  return node !== null && canvas.contains(node);
};

/** macOS: `navigator.platform` starts with `Mac` (decision 19). */
export const isMac = (platform: string): boolean => platform.startsWith('Mac');

/** The chat's input with nothing typed: right after 적용, 실행 취소 is of the model (U-27). */
const emptyChat = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement &&
  target.dataset.testid === 'chat-input' &&
  target.value === '';

export type EditShortcut = 'undo' | 'redo' | 'delete';

/**
 * The edit key a key press is (decision 19, FR-08, FR-10): Ctrl+Z undo,
 * Ctrl+Shift+Z and Ctrl+Y redo (Cmd on macOS); Delete or Backspace alone.
 * Where the focus is decides whether the app takes it (`useEditShortcuts`).
 */
export function editShortcut(
  event: Pick<
    KeyboardEvent,
    'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'
  >,
  mac: boolean,
): EditShortcut | null {
  const { key, ctrlKey, metaKey, shiftKey, altKey } = event;
  if (key === 'Delete' || key === 'Backspace') {
    return ctrlKey || metaKey || shiftKey || altKey ? null : 'delete';
  }
  const mod = mac ? metaKey && !ctrlKey : ctrlKey && !metaKey;
  if (!mod || altKey) return null;
  switch (key.toLowerCase()) {
    case 'z':
      return shiftKey ? 'redo' : 'undo';
    case 'y':
      return shiftKey ? null : 'redo';
    default:
      return null;
  }
}

/**
 * The window's edit keys (F10 FR-08, FR-10): undo and redo unless the
 * focus is in a field or a dialog is open; Delete and Backspace on the
 * canvas ask to delete the chosen entity (the same dialog as the entity
 * form's 지우기), or delete the chosen relationship (F11). React Flow's own delete key is off (`deleteKeyCode`).
 */
export function useEditShortcuts(): void {
  const store = useAppStore();
  useEffect(() => {
    const mac = isMac(navigator.platform);
    // Whether the last press was on a panel of the canvas. Seen in the
    // capture phase: the minimap's d3 handlers stop its propagation.
    let pressedPanel = false;
    const onPress = (event: PointerEvent) => {
      pressedPanel =
        event.target instanceof Element && event.target.closest(PANEL) !== null;
    };
    const onKey = (event: KeyboardEvent) => {
      const shortcut = editShortcut(event, mac);
      if (shortcut === null || modalOpen()) return;
      if (
        typing(event.target) &&
        !(shortcut === 'undo' && emptyChat(event.target))
      )
        return;
      const state = store.getState();
      if (shortcut === 'delete') {
        const entity = state.selection?.entity;
        const { relationship } = state;
        if (!onCanvas(event.target, pressedPanel)) return;
        if (entity === undefined && relationship === null) return;
        if (!canEdit(state)) return;
        event.preventDefault();
        if (entity !== undefined) state.askDelete(entity);
        // No question, as for an attribute: one undo brings it all back (F11).
        else void state.execute(deleteRelationshipCommand(relationship!));
        return;
      }
      event.preventDefault();
      void (shortcut === 'undo' ? state.undo() : state.redo());
    };
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [store]);
}
