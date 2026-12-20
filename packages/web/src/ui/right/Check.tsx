import type { InputHTMLAttributes } from 'react';

type CheckProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'className' | 'disabled' | 'onChange' | 'onClick' | 'onToggle'
> & {
  'data-testid'?: string;
  /** Locked (a migrated attribute, a model that cannot be edited). */
  locked: boolean;
  /** Told the new state of a press on an open check box. */
  onToggle: (checked: boolean) => void;
};

/**
 * The Design System's check box (20px, radius 4, `.check`). Locked, it is
 * `aria-disabled` like the cells and the buttons, not `disabled`: it stays
 * in the tab order with its `title`, and a press neither turns it nor runs
 * anything.
 */
export function Check({ locked, onToggle, ...props }: CheckProps) {
  return (
    <input
      {...props}
      type="checkbox"
      className="check"
      aria-disabled={locked ? true : undefined}
      onClick={(event) => {
        if (locked) event.preventDefault();
      }}
      onChange={(event) => {
        if (!locked) onToggle(event.currentTarget.checked);
      }}
    />
  );
}
