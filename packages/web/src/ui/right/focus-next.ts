/**
 * After a button that goes away with its press: the focus it would drop goes
 * to `testId`. Focus that is somewhere (a dialog that opened) stays there,
 * but for a dialog's own box, which holds it for want of better: from there
 * it goes to `testId` inside.
 */
export function focusNext(testId: string): void {
  requestAnimationFrame(() => {
    const { activeElement } = document;
    const to = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    const nowhere =
      activeElement === null ||
      activeElement === document.body ||
      (activeElement.getAttribute('role') === 'dialog' &&
        activeElement.contains(to));
    if (nowhere) to?.focus();
  });
}
