import type { KeyboardEvent } from 'react';
import { focusNext } from './right/focus-next';

const STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/**
 * One of a few, drawn as the Design System's segment (P-06): a radio group
 * that Tab enters at the chosen one and the arrow keys choose in, round the
 * ends (the ARIA radio group).
 */
export function Segment<T extends string>({
  label,
  prefix,
  choices,
  value,
  disabled = false,
  locked = false,
  className = 'radios segment',
  onChoose,
}: {
  label: string;
  /** Of the test ids: `<prefix>-<value>`. */
  prefix: string;
  choices: readonly { value: T; label: string }[];
  value: T;
  disabled?: boolean;
  /** Not to be chosen in now, but still in the tab order. */
  locked?: boolean;
  className?: string;
  onChoose(value: T): void;
}) {
  const choose = (next: T) => {
    if (locked) return;
    onChoose(next);
    // The choice may draw another form, with this group anew in it.
    focusNext(`${prefix}-${next}`);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = STEPS[event.key];
    if (step === undefined || locked || disabled) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
      return;
    }
    event.preventDefault();
    const at = choices.findIndex((choice) => choice.value === value);
    const n = (at + step + choices.length) % choices.length;
    event.currentTarget
      .querySelectorAll<HTMLElement>('[role="radio"]')
      [n]?.focus();
    choose(choices[n]!.value);
  };
  return (
    <div
      className={className}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {choices.map((choice) => (
        <button
          key={choice.value}
          type="button"
          role="radio"
          className="radio"
          aria-checked={choice.value === value}
          aria-disabled={locked ? true : undefined}
          tabIndex={choice.value === value ? 0 : -1}
          data-testid={`${prefix}-${choice.value}`}
          disabled={disabled}
          onClick={() => choose(choice.value)}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}
