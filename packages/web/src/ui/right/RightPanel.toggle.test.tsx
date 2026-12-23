import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { change, openApp, renderWith, tearDownApps } from '../../testing/app';
import { RightPanel } from './RightPanel';

afterEach(tearDownApps);

const click = (id: string) =>
  act(() => fireEvent.click(screen.getByTestId(id)));

async function panel() {
  const h = await openApp();
  renderWith(h, <RightPanel />);
  return h;
}

test('closed, the panel is a strip with the open button; the focus goes from one button to the other', async () => {
  const h = await panel();
  const aside = screen.getByTestId('right-panel');
  expect(aside.style.width).not.toBe('32px');
  click('right-panel-close');
  expect(aside.style.width).toBe('32px');
  expect(screen.queryByTestId('right-panel-resizer')).toBeNull();
  expect(document.activeElement).toBe(screen.getByTestId('right-panel-open'));
  click('right-panel-open');
  expect(h.store.getState().rightPanelOpen).toBe(true);
  expect(screen.getByTestId('right-panel-resizer')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByTestId('right-panel-close'));
});

test('a text typed in a form is there after closing and opening', async () => {
  const h = await panel();
  change(() => h.store.getState().openNewEntity(() => undefined as never));
  const typed = () =>
    screen.getByTestId<HTMLInputElement>('new-entity-name').value;
  fireEvent.change(screen.getByTestId('new-entity-name'), {
    target: { value: '배송' },
  });
  click('right-panel-close');
  click('right-panel-open');
  expect(typed()).toBe('배송');
});

test('choosing keeps a closed panel closed; the problem count and "엔터티 추가" open it', async () => {
  const h = await panel();
  const open = () => h.store.getState().rightPanelOpen;
  click('right-panel-close');
  change(() => h.store.getState().revealEntity('order'));
  expect(open()).toBe(false);
  change(() => h.store.getState().setRightTab('issues'));
  expect(open()).toBe(true);
  click('right-panel-close');
  change(() => h.store.getState().openNewEntity(() => undefined as never));
  expect(open()).toBe(true);
});
