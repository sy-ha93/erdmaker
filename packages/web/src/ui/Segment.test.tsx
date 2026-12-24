import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, test } from 'vitest';
import { Segment } from './Segment';

const CHOICES = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C' },
] as const;

function Host({ locked = false }: { locked?: boolean }) {
  const [value, setValue] = useState<'a' | 'b' | 'c'>('a');
  return (
    <Segment<'a' | 'b' | 'c'>
      label="x"
      prefix="s"
      choices={CHOICES}
      value={value}
      locked={locked}
      onChoose={setValue}
    />
  );
}

const chosen = () =>
  screen.getByRole('radio', { checked: true }).getAttribute('data-testid');
const press = (key: string, more = {}) =>
  fireEvent.keyDown(document.activeElement!, { key, ...more });

test('the arrows choose and move the focus, round the ends; Tab stops at the chosen one only', () => {
  render(<Host />);
  screen.getByTestId('s-a').focus();
  press('ArrowRight');
  expect(chosen()).toBe('s-b');
  expect(document.activeElement).toBe(screen.getByTestId('s-b'));
  press('ArrowLeft');
  press('ArrowUp');
  expect(chosen()).toBe('s-c');
  press('ArrowDown');
  expect(chosen()).toBe('s-a');
  press('ArrowRight', { altKey: true });
  expect(chosen()).toBe('s-a');
  expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual([
    0, -1, -1,
  ]);
});

test('a locked one stays as it is', () => {
  render(<Host locked />);
  screen.getByTestId('s-a').focus();
  press('ArrowRight');
  fireEvent.click(screen.getByTestId('s-b'));
  expect(chosen()).toBe('s-a');
});
