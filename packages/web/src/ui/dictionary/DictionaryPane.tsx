import type { ReadonlyModel } from '@erdmaker/core';
import type { AppState } from '../../state/store';
import {
  domainsOf,
  isShared,
  KIND_LABEL,
  termsOf,
  usesOf,
  wordsOf,
  type DictionaryKind,
} from '../../view/dictionary';
import { CloseIcon } from '../icons';
import { canEdit } from '../right/editable';
import { useApp } from '../store-context';
import { DomainFields, TermFields, WordFields } from './fields';
import { NewItem } from './NewItem';

/** Whether a dictionary item stands in the canvas's place. */
export const itemShown = (state: AppState): boolean =>
  state.leftTab === 'dictionary' &&
  state.dictionary.item !== null &&
  state.status === 'ready' &&
  state.switching === null;

/**
 * An item of the dictionary in the canvas's place (F13, Design System
 * "단어사전 화면"): its fields, for a term how its words make the physical
 * name, where it is used, and 지우기. The canvas waits under it.
 */
export function DictionaryPane() {
  const shown = useApp(itemShown);
  const model = useApp((state) => state.loaded?.model);
  const { kind, item } = useApp((state) => state.dictionary);
  const open = useApp((state) => state.openDictionary);
  if (!shown || model === undefined || item === null) return null;
  const creating = 'create' in item;
  const label = KIND_LABEL[kind];
  return (
    <section
      className="dictionary-pane"
      data-testid="dictionary-pane"
      aria-label={label}
    >
      <div className="card dictionary-card">
        <header className="dictionary-head">
          <h2 className="dictionary-title">
            {creating ? `새 ${label}` : label}{' '}
            {!creating && <span className="form-id mono">{item.id}</span>}
          </h2>
          <button
            type="button"
            className="icon-button"
            data-testid="dictionary-close"
            aria-label="닫고 캔버스 보기"
            title="닫고 캔버스 보기"
            onClick={() => open(kind, null)}
          >
            <CloseIcon />
          </button>
        </header>
        {creating ? (
          <NewItem
            key={`${kind}/${item.create}`}
            model={model}
            kind={kind}
            name={item.create}
          />
        ) : (
          <Item
            key={`${kind}/${item.id}`}
            model={model}
            kind={kind}
            id={item.id}
          />
        )}
      </div>
    </section>
  );
}

function Item({
  model,
  kind,
  id,
}: {
  model: ReadonlyModel;
  kind: DictionaryKind;
  id: string;
}) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const word =
    kind === 'word' ? wordsOf(model).find((each) => each.id === id) : undefined;
  const term =
    kind === 'term' ? termsOf(model).find((each) => each.id === id) : undefined;
  const domain =
    kind === 'domain'
      ? domainsOf(model).find((each) => each.id === id)
      : undefined;
  if (word === undefined && term === undefined && domain === undefined) {
    return (
      <p className="panel-empty" data-testid="dictionary-gone">
        사전에 없습니다. 지워졌거나 실행 취소로 사라졌습니다
      </p>
    );
  }
  return (
    <>
      <div className="form-fields">
        {word !== undefined && <WordFields word={word} />}
        {term !== undefined && <TermFields model={model} term={term} />}
        {domain !== undefined && <DomainFields model={model} domain={domain} />}
      </div>
      <UsesList model={model} kind={kind} id={id} />
      <div className="form-actions">
        <button
          type="button"
          className="button small danger-text"
          data-testid="dictionary-delete"
          aria-disabled={editable ? undefined : true}
          onClick={() => {
            // No question: undo brings it back, and the core refuses one in use.
            if (editable) void execute({ type: `${kind}.delete`, id });
          }}
        >
          지우기
        </button>
      </div>
    </>
  );
}

/** The most attributes listed. */
const USE_LIMIT = 50;

/** The terms and attributes that use the item; an attribute goes to its box. */
function UsesList({
  model,
  kind,
  id,
}: {
  model: ReadonlyModel;
  kind: DictionaryKind;
  id: string;
}) {
  const open = useApp((state) => state.openDictionary);
  const revealEntity = useApp((state) => state.revealEntity);
  const { terms, attributes } = usesOf(model, kind, id);
  const count = terms.length + attributes.length;
  const more =
    Math.max(0, terms.length - USE_LIMIT) +
    Math.max(0, attributes.length - USE_LIMIT);
  return (
    <div className="dictionary-uses" data-testid="dictionary-uses">
      <h3 className="field-label">쓰는 곳 {count}</h3>
      {isShared(model, kind, id) && (
        <p className="panel-empty" data-testid="dictionary-shared">
          모델 폴더 밖의 공용 사전입니다. 다른 모델이 쓰는 곳은 세지 않으니,
          지우거나 고치기 전에 확인하세요.
        </p>
      )}
      {count > 0 && (
        <div className="dictionary-chips">
          {terms.slice(0, USE_LIMIT).map((term) => (
            <button
              key={`term/${term.id}`}
              type="button"
              className="button small"
              onClick={() => open('term', { id: term.id })}
            >
              용어 {term.name}
            </button>
          ))}
          {attributes.slice(0, USE_LIMIT).map(({ entity, attribute, text }) => (
            <button
              key={`${entity}.${attribute}`}
              type="button"
              className="button small"
              onClick={() => revealEntity(entity, { attribute })}
            >
              {text}
            </button>
          ))}
          {more > 0 && <span>외 {more}곳</span>}
        </div>
      )}
    </div>
  );
}
