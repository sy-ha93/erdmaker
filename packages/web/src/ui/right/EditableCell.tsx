import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  lostDraftMessage,
  type EditTarget,
  type FieldEdit,
} from '../../view/edit-commands';
import { useApp, useAppStore } from '../store-context';
import { holdDraft } from './drafts';
import { canEdit } from './editable';

export interface EditableCellProps {
  testId: string;
  /**
   * The input's ID, for a form's `<label htmlFor>` to name it; without it,
   * `label` is the input's `aria-label`.
   */
  id?: string;
  /** The field's name: the input's accessible name, and a closed cell's with its value. */
  label: string;
  /** The model's value as the input's text. */
  value: string;
  /** What committing `text` does, read off the model at commit time. */
  toEdit: (text: string) => FieldEdit;
  /**
   * What the cell edits. Given, a draft whose target a change of the model
   * takes away (the cell goes with it) is told in the toast (FR-04).
   */
  target?: EditTarget;
  /**
   * `cell`: shows `display` until opened by a click or Enter (FR-13);
   * `field`: always an input; `text`: a text box committed by Ctrl+Enter.
   */
  kind?: 'cell' | 'field' | 'text';
  /** What a closed cell shows; the value when not given. */
  display?: ReactNode;
  placeholder?: string;
  /** A `datalist` the input offers. */
  list?: string;
  /** Locked (a migrated attribute's cell): never opens. */
  disabled?: boolean;
  title?: string;
  /** The `data-testid` of the text under the input. */
  errorTestId?: string;
  /**
   * The ID of a text elsewhere that describes the cell (a table row's error
   * row); without it, the cell's own text under the input does, while shown.
   */
  describedBy?: string;
  className?: string;
  /**
   * Told when a draft starts (`true`: text that differs from the model's
   * value is typed) and when it is let go (`false`). A field lets it go when
   * the draft ends (committed, dropped, typed back to the model's value, or
   * the model came to that value); a cell holds it till it closes, so what
   * it was bound to (a name cell's name) does not change under the focused
   * input. Opening a cell starts none.
   */
  onDraft?: (active: boolean) => void;
  /**
   * Told the input error (or `null`) as it changes; given, the cell does not
   * show it under the input itself (a table row shows it, appendix E.4).
   */
  onError?: (error: string | null) => void;
}

/**
 * One text cell or field of the right panel (decision 9): Enter (Ctrl+Enter
 * in a text box) or leaving it commits once, Escape drops the text, the
 * same value gives no command. A draft is only text that differs from the
 * model (FR-04): an opened cell, text typed back to the model's value, or
 * text the model comes to hold has none and shows the model's value as it
 * changes, and committing it gives no command. A draft stays
 * (`data-editing`) through a change of the model and through a refused
 * write permission (analysis 5.1), until it is committed or dropped; when
 * the change takes its target away, the cell goes and the toast tells the
 * text was not saved. An input error shows under it, with no command
 * (decision 24).
 */
export function EditableCell({
  testId,
  id,
  label,
  value,
  toEdit,
  target,
  kind = 'cell',
  display,
  placeholder,
  list,
  disabled = false,
  title,
  errorTestId,
  describedBy,
  className,
  onDraft,
  onError,
}: EditableCellProps) {
  const store = useAppStore();
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const generation = useApp((state) => state.generation);
  const [draft, setDraftState] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  // The latest draft and `toEdit`, read by events of an older render (a
  // blur while the cell closes) and by the answer of an edit.
  const draftRef = useRef<string | null>(null);
  const toEditRef = useRef(toEdit);
  const onDraftRef = useRef(onDraft);
  const onErrorRef = useRef(onError);
  const targetRef = useRef(target);
  // The folder and model it was drawn for: another one's model is no target's.
  const generationRef = useRef(generation);
  useLayoutEffect(() => {
    toEditRef.current = toEdit;
    onDraftRef.current = onDraft;
    onErrorRef.current = onError;
    targetRef.current = target;
    generationRef.current = generation;
  });
  // Whether `onDraft(true)` was told and not yet let go.
  const held = useRef(false);
  // Before paint: the error shows elsewhere in the same frame as the input's red.
  useLayoutEffect(() => {
    onErrorRef.current?.(error);
  }, [error]);
  // An edit under way (a write permission asked): no second commit.
  const pending = useRef(false);
  const mounted = useRef(true);
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<'input' | 'button' | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Gone with a draft not sent: if its target went too (an outside
      // change, an undo, MCP), the text is not saved; the toast says so (FR-04).
      const text = draftRef.current;
      const aim = targetRef.current;
      if (text === null || aim === undefined || pending.current) return;
      const state = store.getState();
      const drawn = generationRef.current;
      if (
        state.generation.folder !== drawn.folder ||
        state.generation.model !== drawn.model
      ) {
        return;
      }
      const message = lostDraftMessage(state.loaded?.model, aim, text);
      if (message !== null) state.refuse(message);
    };
  }, [store]);

  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === 'input') {
      input.current?.focus();
      input.current?.select();
    }
    if (target === 'button') button.current?.focus();
  });

  const locked = disabled || !editable;
  const cell = kind === 'cell';
  const hold = (next: boolean) => {
    if (held.current === next) return;
    held.current = next;
    onDraftRef.current?.(next);
  };
  const setDraft = (text: string | null) => {
    draftRef.current = text;
    setDraftState(text);
    // An open cell holds a draft's binding till it closes (`finish`).
    if (text !== null) hold(true);
    else if (!(cell && open)) hold(false);
  };
  // The model came to the draft's text (an outside change, an undo, MCP):
  // no draft is left, and the input follows the model from now (FR-04).
  // The cell's own commit landing is left to its answer (`commit`), which closes the cell.
  const valueRef = useRef(value);
  useLayoutEffect(() => {
    valueRef.current = value;
    if (!pending.current && draftRef.current === value) setDraft(null);
    // Only a change of the model's value; `setDraft` is the render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const editing = draft !== null && draft !== value;
  const shown = draft !== null || open || !cell;

  /** The text is committed or dropped: back to the model's value. */
  const finish = (refocus: boolean) => {
    setDraft(null);
    setError(null);
    if (!cell) return;
    setOpen(false);
    hold(false);
    if (refocus) focusNext.current = 'button';
  };

  const commit = (refocus: boolean) => {
    const text = draftRef.current;
    if (pending.current) return;
    if (text === null) {
      if (cell && open) finish(refocus);
      return;
    }
    if (locked) return;
    const edit = toEditRef.current(text);
    if (edit.error !== undefined) {
      setError(edit.error);
      return;
    }
    if (edit.command === undefined) {
      finish(refocus);
      return;
    }
    pending.current = true;
    // Called within the event: a write permission to ask leaves before any await (FR-05).
    void execute(edit.command).then((result) => {
      pending.current = false;
      if (result.ok && edit.notice !== undefined) {
        store.getState().tell(edit.notice);
      }
      if (!mounted.current || draftRef.current !== text) return;
      // Refused: the text stays to commit again or drop; the toast or the band says why.
      if (result.ok) finish(refocus);
      // Unless the model came to it meanwhile: then it is no draft (FR-04).
      else if (text === valueRef.current) setDraft(null);
    });
  };

  // The top bar's undo and redo drop this text as Escape does (FR-08).
  const dropRef = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    dropRef.current = () => finish(true);
  });
  useEffect(() => {
    if (!editing) return;
    return holdDraft(() => dropRef.current());
  }, [editing]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish(true);
      return;
    }
    if (event.key !== 'Enter') return;
    if (kind === 'text' && !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    commit(true);
  };

  // Opened, the cell has no draft: it shows the model's value, whatever it becomes, till typed in.
  const start = () => {
    if (locked) return;
    setOpen(true);
    focusNext.current = 'input';
  };

  const ownError = error !== null && onError === undefined;
  const errorLine = ownError && (
    <span
      className="field-error"
      id={errorId}
      data-testid={errorTestId}
      role="alert"
    >
      {error}
    </span>
  );
  const description = describedBy ?? (ownError ? errorId : undefined);

  if (!shown) {
    const text = display ?? value;
    // The button's name says the field and what it holds (the ID under a blank physical name).
    const held = value === '' ? (placeholder ?? '') : value;
    return (
      <span className={`editable ${className ?? ''}`}>
        <button
          ref={button}
          type="button"
          className="editable-cell"
          data-testid={testId}
          aria-label={held === '' ? label : `${label}: ${held}`}
          aria-disabled={locked ? true : undefined}
          aria-describedby={description}
          title={title}
          onClick={start}
          onKeyDown={(event) => {
            // Enter opens the cell (FR-13); not left to the button's own click.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            start();
          }}
        >
          {text === '' && placeholder !== undefined ? (
            <span className="editable-placeholder">{placeholder}</span>
          ) : (
            text
          )}
        </button>
      </span>
    );
  }

  const common = {
    ref: input,
    id,
    className: 'input',
    'data-testid': testId,
    'data-editing': editing ? 'true' : undefined,
    'aria-label': id === undefined ? label : undefined,
    'aria-disabled': locked ? true : undefined,
    'aria-invalid': error !== null ? true : undefined,
    'aria-describedby': description,
    readOnly: locked,
    title,
    placeholder,
    value: draft ?? value,
    onChange: (event: { target: { value: string } }) => {
      const text = event.target.value;
      // Typed back to the model's value: no draft, the input follows the model again (FR-04).
      setDraft(text === value ? null : text);
      setError(null);
    },
    onKeyDown,
    onBlur: () => commit(false),
  };
  return (
    <span className={`editable ${className ?? ''}`}>
      {kind === 'text' ? (
        <textarea {...common} rows={3} />
      ) : (
        <input {...common} type="text" list={list} />
      )}
      {errorLine}
    </span>
  );
}
