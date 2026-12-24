import type { Command, ReadonlyModel } from '@erdmaker/core';
import {
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Names } from '../../state/memory';
import {
  addAttributeCommand,
  attributeNameCommand,
  deleteAttributeCommand,
  moveCommand,
  notNullCommand,
  pkCommand,
  typeCommand,
} from '../../view/edit-commands';
import { scopeMark, type Attribute, type Entity } from '../../view/names';
import { withNaming, withNewNaming } from '../../view/naming';
import { keyMarks } from '../../view/panel';
import { refusalText } from '../../view/refusal-text';
import { attributeEdits } from '../../view/relationship-edit';
import { domainChoices, typeEditText } from '../../view/type-text';
import { physicalTypeText, typeText } from '../../view/types';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from '../icons';
import { useApp } from '../store-context';
import { Check } from './Check';
import { canEdit } from './editable';
import { EditableCell } from './EditableCell';

/** The title of a migrated attribute's locked cells (appendix E.4). */
export const MIGRATED_TITLE = '관계에서 이주된 속성이라 여기서 고치지 못합니다';

/** The key column's marks besides the PK check: `FK`, `AK`. */
const otherMarks = (entity: Entity, attribute: Attribute) =>
  keyMarks(entity, attribute)
    .split(' ')
    .filter((mark) => mark !== '' && mark !== 'PK');

/**
 * A name that may break before and after each `_` (a `<wbr>` on each side):
 * a physical name in a narrow column breaks between its words, not inside
 * one. The line takes the later break, so a `_` ends its line whenever it
 * fits there and starts the next one only when it does not; a `<wbr>` after
 * it alone would leave that `_` on a line of its own (the column's
 * emergency break comes before it).
 */
export function breakable(text: string): ReactNode {
  if (!text.includes('_')) return text;
  const parts = text.split('_');
  return parts.map((part, index) => (
    <Fragment key={index}>
      {part}
      {index < parts.length - 1 && (
        <>
          <wbr />_<wbr />
        </>
      )}
    </Fragment>
  ));
}

/**
 * A type as one token (`string(200)`, `DECIMAL(12,2)`) that may break only
 * after its first `(`, between the base and its arguments, and only when the
 * whole does not fit (`.attr-type` keeps the rest unbroken): a break inside
 * the arguments (`string(20` / `0)`) would read as another type.
 */
export function typeToken(text: string): ReactNode {
  const at = text.indexOf('(');
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at + 1)}
      <wbr />
      {text.slice(at + 1)}
    </>
  );
}

/** A type written like the examples in an error (`decimal(12,2)`): kept on one line. */
const TOKEN = /([a-z][a-z0-9_]*\([0-9, ]*\))/;

/** An input error's text, its example types each unbroken (`.error-token`). */
export function errorText(text: string): ReactNode {
  return text.split(TOKEN).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="error-token">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** Whether a relationship migrated the attribute in: some of its cells are locked (`attributeEdits`). */
export const isMigrated = (attribute: Attribute): boolean =>
  (attribute.migratedFrom?.length ?? 0) > 0;

/**
 * The attribute table (FR-13): every attribute in file order, whatever the
 * level, with its key, name, type and NOT NULL cells and its order buttons.
 * The name is the names setting's; of a migrated attribute only the name and
 * NOT NULL may open (`attributeEdits`, F11). Clicking a row chooses its attribute.
 */
export function AttrTable({
  model,
  entity,
}: {
  model: ReadonlyModel;
  entity: Entity;
}) {
  const highlighted = useApp((state) => state.selection?.attribute);
  const names = useApp((state) => state.names);
  const select = useApp((state) => state.select);
  const domains = useId();
  const body = useRef<HTMLTableSectionElement>(null);
  const add = useRef<HTMLInputElement>(null);
  // Where the focus goes once a row's Delete or Alt+arrow is in the model.
  const refocus = useRef<Refocus | null>(null);

  useLayoutEffect(() => {
    const wanted = refocus.current;
    if (wanted === null) return;
    // The attributes' rows only: an error row under one is not counted.
    const rows = [
      ...(body.current?.querySelectorAll<HTMLElement>(':scope > tr.attr-row') ??
        []),
    ];
    const at = rows.findIndex(
      (row) => row.dataset.testid === `attr-row-${wanted.id}`,
    );
    if (wanted.kind === 'move') {
      if (at !== wanted.index) return;
      rows[at]!.focus();
    } else {
      if (at >= 0) return;
      (rows[wanted.index] ?? rows.at(-1) ?? add.current)?.focus();
    }
    refocus.current = null;
  });

  return (
    <>
      <table className="attr-table" data-testid="attr-table">
        <thead>
          <tr>
            <th scope="col">키</th>
            <th scope="col">이름</th>
            <th scope="col">타입</th>
            <th scope="col" title="NOT NULL">
              {/* A short head for the narrow column; its name stays NOT NULL. */}
              <span aria-hidden="true">NN</span>
              <span className="visually-hidden">NOT NULL</span>
            </th>
            <th scope="col">
              <span className="visually-hidden">순서</span>
            </th>
          </tr>
        </thead>
        <tbody ref={body}>
          {entity.attributes.map((attribute, index) => (
            <AttrRow
              key={attribute.id}
              model={model}
              entity={entity}
              attribute={attribute}
              names={names}
              index={index}
              highlighted={highlighted === attribute.id}
              domains={domains}
              refocusRef={refocus}
              onChoose={() =>
                select({ entity: entity.id, attribute: attribute.id })
              }
            />
          ))}
        </tbody>
        <tfoot>
          <tr className="attr-add-row">
            <td colSpan={5}>
              <AddRow input={add} model={model} entity={entity} names={names} />
            </td>
          </tr>
        </tfoot>
      </table>
      <datalist id={domains}>
        {domainChoices(model).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  );
}

/**
 * The row to focus once a row's key is in the model: the moved one at its
 * new `index`, or the one now at the deleted one's `index`.
 */
interface Refocus {
  kind: 'move' | 'delete';
  id: string;
  index: number;
}

/**
 * The "속성 추가" row (FR-15): Enter, or leaving it with text, adds an
 * attribute at the end; blank text does nothing. Added, the input is empty
 * and keeps the focus for the next one. Refused by the core, the text stays
 * with the core's message under it until the next input.
 */
function AddRow({
  input,
  model,
  entity,
  names,
}: {
  input: RefObject<HTMLInputElement | null>;
  model: ReadonlyModel;
  entity: Entity;
  names: Names;
}) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const [text, setTextState] = useState('');
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const textRef = useRef('');
  const pending = useRef(false);
  const setText = (next: string) => {
    textRef.current = next;
    setTextState(next);
  };

  const commit = () => {
    const sent = textRef.current;
    const command = withNewNaming(
      model,
      entity,
      addAttributeCommand(entity.id, names, sent),
    );
    if (command === null || pending.current || !editable) return;
    pending.current = true;
    // Called within the event: a write permission to ask leaves before any await (FR-05).
    void execute(command).then((result) => {
      pending.current = false;
      if (result.ok) {
        if (textRef.current === sent) setText('');
        return;
      }
      // Permission and "not editable" speak in the bands; the core's refusal here too.
      if (result.code !== 'not-editable' && result.code !== 'not-writable') {
        setError(refusalText(result.message));
      }
    });
  };

  return (
    <span className="editable attr-add-field">
      {/* The Feather plus inside the input's start (named by the input). */}
      <span className="attr-add-icon">
        <PlusIcon />
      </span>
      <input
        ref={input}
        type="text"
        className="input"
        data-testid="attr-add"
        aria-label="속성 추가"
        placeholder="속성 추가"
        aria-disabled={editable ? undefined : true}
        aria-invalid={error !== null ? true : undefined}
        aria-describedby={error !== null ? errorId : undefined}
        readOnly={!editable}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          commit();
        }}
        onBlur={commit}
      />
      {error !== null && (
        <span
          className="field-error"
          id={errorId}
          data-testid="attr-add-error"
          role="alert"
        >
          {error}
        </span>
      )}
    </span>
  );
}

function AttrRow({
  model,
  entity,
  attribute,
  names,
  index,
  highlighted,
  domains,
  refocusRef,
  onChoose,
}: {
  model: ReadonlyModel;
  entity: Entity;
  attribute: Attribute;
  names: Names;
  index: number;
  highlighted: boolean;
  domains: string;
  refocusRef: RefObject<Refocus | null>;
  onChoose: () => void;
}) {
  const first = index === 0;
  const last = index === entity.attributes.length - 1;
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const id = attribute.id;
  const testId = `attr-row-${id}`;
  // An attribute without its own scope takes the entity's (format v0).
  const scope = attribute.scope ?? entity.scope;
  const mark = scopeMark(scope);
  const migrated = isMigrated(attribute);
  const lockTitle = migrated ? MIGRATED_TITLE : undefined;
  const edits = attributeEdits(model, attribute);
  const physical = attribute.physical?.name;
  // A name draft keeps the name it was opened for (decision 9); the second
  // line is the other name of that one, not of the setting, till it ends.
  const [bound, setBound] = useState<Names | null>(null);
  const field = bound ?? names;
  const other =
    field === 'logical'
      ? (physical ?? (scope === 'logical' ? '' : id))
      : attribute.name;
  const [nameError, setNameError] = useState<string | null>(null);
  const [typeError, setTypeError] = useState<string | null>(null);
  // The error row's texts describe their cells (aria-describedby).
  const errorIds = useId();
  const nameErrorId = `${errorIds}-name`;
  const typeErrorId = `${errorIds}-type`;
  const second = physicalTypeText(model, attribute);
  const primary = keyMarks(entity, attribute).split(' ').includes('PK');
  const marks = otherMarks(entity, attribute);

  /** Runs a check's or a button's command within its event (FR-05). */
  const run = (command: Command | null, then?: Refocus) => {
    if (command === null || !editable) return;
    if (then !== undefined) refocusRef.current = then;
    void execute(command).then((result) => {
      if (!result.ok && then !== undefined) refocusRef.current = null;
    });
  };

  /** The row's own keys (FR-15), only with the focus on the row itself, not in a cell. */
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Delete') {
      event.preventDefault();
      run(deleteAttributeCommand(entity.id, id), { kind: 'delete', id, index });
      return;
    }
    if (!event.altKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const up = event.key === 'ArrowUp';
    run(moveCommand(entity, id, up ? 'up' : 'down'), {
      kind: 'move',
      id,
      index: up ? index - 1 : index + 1,
    });
  };

  return (
    <>
      <tr
        className="attr-row"
        data-testid={testId}
        data-highlighted={highlighted}
        data-error={nameError !== null || typeError !== null ? true : undefined}
        tabIndex={0}
        onClick={onChoose}
        onKeyDown={onKeyDown}
      >
        <td className="attr-key">
          <Check
            data-testid={`${testId}-pk`}
            aria-label="PK"
            checked={primary}
            locked={migrated || !editable}
            title={lockTitle}
            onToggle={(checked) => run(pkCommand(entity, id, checked))}
          />
          {marks.length > 0 && (
            // The key marks as badges, one a line (appendix J).
            <span className="key-marks">
              {marks.map((mark) => (
                <span key={mark} className="key-badge">
                  {mark}
                </span>
              ))}
            </span>
          )}
        </td>
        <td className="attr-name">
          <NameCell
            testId={testId}
            model={model}
            entity={entity}
            attribute={attribute}
            field={field}
            disabled={!edits.names}
            title={edits.names ? undefined : lockTitle}
            describedBy={nameError !== null ? nameErrorId : undefined}
            onDraft={(active) => setBound(active ? field : null)}
            onError={setNameError}
          />
          {mark !== undefined && <span className="scope-mark">{mark}</span>}
          <span className="attr-other-name">{breakable(other)}</span>
        </td>
        <td className="attr-type">
          <EditableCell
            testId={`${testId}-type`}
            label="타입"
            value={typeEditText(model, attribute)}
            display={
              <>
                <span className="attr-type-logical">
                  {typeToken(typeText(model, attribute, 'logical'))}
                </span>
                {second !== undefined && (
                  <span className="attr-type-physical mono">
                    {typeToken(second)}
                  </span>
                )}
              </>
            }
            list={domains}
            disabled={migrated}
            title={lockTitle}
            toEdit={(text) => typeCommand(model, entity.id, attribute, text)}
            target={{ entity: entity.id, attribute: id }}
            describedBy={typeError !== null ? typeErrorId : undefined}
            onError={setTypeError}
          />
        </td>
        <td className="attr-notnull">
          <Check
            data-testid={`${testId}-notnull`}
            aria-label="NOT NULL"
            checked={attribute.nullable === false}
            locked={!edits.notNull || !editable}
            title={edits.notNull ? undefined : lockTitle}
            onToggle={(checked) =>
              run(notNullCommand(entity.id, attribute, checked))
            }
          />
        </td>
        <td className="attr-order">
          <OrderButton
            testId={`${testId}-up`}
            label="위로"
            off={first || !editable}
            onPress={() => run(moveCommand(entity, id, 'up'))}
          >
            <ArrowUpIcon />
          </OrderButton>
          <OrderButton
            testId={`${testId}-down`}
            label="아래로"
            off={last || !editable}
            onPress={() => run(moveCommand(entity, id, 'down'))}
          >
            <ArrowDownIcon />
          </OrderButton>
        </td>
      </tr>
      {(nameError !== null || typeError !== null) && (
        // The cells' input errors across the whole table, under their row (P1).
        <tr className="attr-error-row">
          <td colSpan={5}>
            {nameError !== null && (
              <span
                className="field-error"
                id={nameErrorId}
                data-testid={`${testId}-name-error`}
                role="alert"
              >
                {errorText(nameError)}
              </span>
            )}
            {typeError !== null && (
              <span
                className="field-error"
                id={typeErrorId}
                data-testid={`${testId}-type-error`}
                role="alert"
              >
                {errorText(typeError)}
              </span>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * The name cell (FR-13): the `field` name, the names setting's or, while a
 * draft is under way, the one it was opened for (its row keeps it): switching
 * the names setting meanwhile (a refused or blank draft is kept, analysis
 * 5.1) neither moves the text to the other name nor commits it there. Once
 * the draft is committed or dropped, the cell follows the setting again.
 */
function NameCell({
  testId,
  model,
  entity,
  attribute,
  field,
  disabled,
  title,
  describedBy,
  onDraft,
  onError,
}: {
  testId: string;
  model: ReadonlyModel;
  entity: Entity;
  attribute: Attribute;
  field: Names;
  disabled: boolean;
  title: string | undefined;
  describedBy: string | undefined;
  onDraft: (active: boolean) => void;
  onError: (error: string | null) => void;
}) {
  const logical = field === 'logical';
  const value = logical ? attribute.name : (attribute.physical?.name ?? '');
  return (
    <EditableCell
      testId={`${testId}-name`}
      label={logical ? '논리명' : '물리명'}
      value={value}
      display={value === '' ? undefined : breakable(value)}
      placeholder={logical ? undefined : attribute.id}
      disabled={disabled}
      title={title}
      describedBy={describedBy}
      toEdit={(text) =>
        withNaming(
          model,
          entity,
          attribute,
          attributeNameCommand(entity.id, attribute, field, text),
        )
      }
      target={{ entity: entity.id, attribute: attribute.id }}
      onDraft={onDraft}
      onError={onError}
    />
  );
}

/**
 * An order button, a Feather arrow: off is `aria-disabled` (it stays in the
 * tab order) and does nothing.
 */
function OrderButton({
  testId,
  label,
  off,
  onPress,
  children,
}: {
  testId: string;
  label: string;
  off: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="icon-button"
      data-testid={testId}
      aria-label={label}
      title={label}
      aria-disabled={off ? true : undefined}
      onClick={() => {
        if (!off) onPress();
      }}
    >
      {children}
    </button>
  );
}
