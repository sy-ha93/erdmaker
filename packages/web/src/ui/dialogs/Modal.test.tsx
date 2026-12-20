import { act, render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { Modal } from './Modal';

/**
 * Two dialogs, the lower opened first (the delete dialog) and the upper over
 * it (a conflict), as `Shell` stacks them; the page around them has a canvas
 * and a right panel, or not.
 */
function Page({
  lower = true,
  upper = true,
  extra = true,
  canvas = true,
}: {
  lower?: boolean;
  upper?: boolean;
  extra?: boolean;
  canvas?: boolean;
}) {
  return (
    <>
      {canvas ? <div data-testid="canvas" tabIndex={-1} /> : null}
      <aside data-testid="right-panel">
        <span>속성</span>
        <button type="button" data-testid="panel-first">
          첫 버튼
        </button>
      </aside>
      <button type="button" data-testid="outside">
        밖
      </button>
      {lower ? (
        <Modal testId="lower" title="아래">
          <button type="button" data-testid="lower-a">
            가
          </button>
          {extra ? (
            <button type="button" data-testid="lower-extra">
              나
            </button>
          ) : null}
        </Modal>
      ) : null}
      {upper ? (
        <Modal testId="upper" title="위">
          <button type="button" data-testid="upper-a">
            다
          </button>
        </Modal>
      ) : null}
    </>
  );
}

const inside = (id: string) =>
  screen.getByTestId(id).contains(document.activeElement);

describe('겹친 대화상자의 초점 (F10 FR-16)', () => {
  test('단계 4 리뷰 2회차: focus moved into the lower dialog while the upper is open is pulled back to the upper', () => {
    render(<Page />);
    expect(inside('upper')).toBe(true);
    act(() => screen.getByTestId('lower-a').focus());
    expect(inside('upper')).toBe(true);
    // And outside both, as before.
    act(() => screen.getByTestId('outside').focus());
    expect(inside('upper')).toBe(true);
  });

  test('단계 4 리뷰 2회차: closing the upper gives the focus back into the lower, which keeps it from then on', () => {
    const { rerender } = render(<Page upper={false} />);
    act(() => screen.getByTestId('lower-extra').focus());
    rerender(<Page />);
    expect(inside('upper')).toBe(true);
    rerender(<Page upper={false} />);
    expect(document.activeElement).toBe(screen.getByTestId('lower-extra'));
    act(() => screen.getByTestId('outside').focus());
    expect(inside('lower')).toBe(true);
  });

  test('단계 4 리뷰 2회차: the upper’s return place gone, the focus goes into the lower dialog, not the body', () => {
    const { rerender } = render(<Page upper={false} />);
    act(() => screen.getByTestId('lower-extra').focus());
    rerender(<Page />);
    rerender(<Page extra={false} />);
    rerender(<Page extra={false} upper={false} />);
    expect(inside('lower')).toBe(true);
  });

  test('단계 4 리뷰 2회차: no dialog left and the return place gone, the focus goes to the canvas, else the right panel', () => {
    for (const canvas of [true, false]) {
      const { rerender, unmount } = render(
        <Page lower={false} upper={false} canvas={canvas} />,
      );
      // A place that goes while the dialog is up (a form's button).
      const gone = document.createElement('button');
      document.body.append(gone);
      act(() => gone.focus());
      rerender(<Page lower={false} canvas={canvas} />);
      expect(inside('upper')).toBe(true);
      gone.remove();
      rerender(<Page lower={false} upper={false} canvas={canvas} />);
      expect(document.activeElement).toBe(
        screen.getByTestId(canvas ? 'canvas' : 'panel-first'),
      );
      unmount();
    }
  });

  test('단계 4 리뷰 3회차: the return place still there but disabled, the focus goes on to the canvas, not the body', () => {
    const { rerender } = render(<Page lower={false} upper={false} />);
    // The button that opened the dialog, disabled while it is up. (A hidden
    // one fails the same way in Chromium; happy-dom still focuses it.)
    const opener = document.createElement('button');
    document.body.append(opener);
    act(() => opener.focus());
    rerender(<Page lower={false} />);
    expect(inside('upper')).toBe(true);
    opener.disabled = true;
    rerender(<Page lower={false} upper={false} />);
    expect(document.activeElement).toBe(screen.getByTestId('canvas'));
    opener.remove();
  });

  test('단계 4 리뷰 3회차: the return place in the lower dialog disabled, the focus goes into the lower dialog', () => {
    const { rerender } = render(<Page upper={false} />);
    const extra = screen.getByTestId<HTMLButtonElement>('lower-extra');
    act(() => extra.focus());
    rerender(<Page />);
    extra.disabled = true;
    rerender(<Page upper={false} />);
    expect(document.activeElement).not.toBe(document.body);
    expect(inside('lower')).toBe(true);
  });
});
