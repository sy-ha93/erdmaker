/**
 * After a button that goes away with its press: the focus it would drop goes
 * to `testId`. Focus that is somewhere (a dialog that opened) stays there.
 */
export function focusNext(testId: string): void {
  requestAnimationFrame(() => {
    const { activeElement } = document;
    if (activeElement !== null && activeElement !== document.body) return;
    document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.focus();
  });
}
