import {
  decomposeTerm,
  type Command,
  type ReadonlyModel,
} from '@erdmaker/core';
import { useRef, useState, type FormEvent } from 'react';
import {
  DOMAIN_TYPE_ERROR,
  domainsOf,
  domainType,
  wordsOf,
  type DictionaryKind,
} from '../../view/dictionary';
import { NAME_EMPTY } from '../../view/edit-commands';
import { refusalText } from '../../view/refusal-text';
import { canEdit } from '../right/editable';
import { FormField } from '../right/EntityForm';
import { useApp } from '../store-context';
import { WordChain } from './fields';

/** The most ways to make a term's name offered. */
const WAY_LIMIT = 20;

/** The form of a new word, term or domain; made, the item itself shows. */
export function NewItem({
  model,
  kind,
  name: initial,
}: {
  model: ReadonlyModel;
  kind: DictionaryKind;
  name: string;
}) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const open = useApp((state) => state.openDictionary);
  const [name, setName] = useState(initial);
  // The word's abbreviation, the domain's type.
  const [second, setSecond] = useState('');
  const [englishName, setEnglishName] = useState('');
  const [domain, setDomain] = useState('');
  // The words of the way chosen; the first way while none is.
  const [way, setWay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);

  const { candidates, unmatched } =
    kind === 'term'
      ? decomposeTerm(model, name)
      : { candidates: [], unmatched: [] };
  const ways = candidates.slice(0, WAY_LIMIT);
  const chosen =
    way === null ? ways[0] : ways.find(({ words }) => words.join(' ') === way);
  const lost = way !== null && chosen === undefined;
  const byId = new Map(wordsOf(model).map((word) => [word.id, word]));

  const command = (): Command | string => {
    const given = name.trim();
    if (given === '') return NAME_EMPTY;
    const optional = (key: string, value: string) =>
      value.trim() === '' ? {} : { [key]: value.trim() };
    switch (kind) {
      case 'word':
        return {
          type: 'word.create',
          name: given,
          ...optional('abbreviation', second),
          ...optional('englishName', englishName),
        };
      case 'term':
        // The dictionary changed under the form.
        if (lost)
          return '고른 단어 조합이 사전에서 없어졌습니다. 다시 고르세요';
        return {
          type: 'term.create',
          name: given,
          ...(chosen === undefined ? {} : { words: chosen.words }),
          ...(chosen?.physicalName === undefined
            ? {}
            : { physicalName: chosen.physicalName }),
          ...optional('domain', domain),
        };
      case 'domain': {
        const read = domainType(model, second);
        return read === undefined
          ? DOMAIN_TYPE_ERROR
          : {
              type: 'domain.create',
              name: given,
              dataType: read.type,
              ...(read.physicalTypes === undefined
                ? {}
                : { physicalTypes: read.physicalTypes }),
            };
      }
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!editable || sending.current) return;
    const made = command();
    if (typeof made === 'string') {
      setError(made);
      return;
    }
    sending.current = true;
    // Within the event: a write permission to ask leaves before any await (FR-05).
    void execute(made).then((result) => {
      sending.current = false;
      if (result.ok) {
        if (result.id !== undefined) open(kind, { id: result.id });
      } else if (
        result.code !== 'not-editable' &&
        result.code !== 'not-writable'
      ) {
        setError(refusalText(result.message));
      }
    });
  };

  const input = (
    field: string,
    label: string,
    value: string,
    set: (value: string) => void,
    placeholder?: string,
    autoFocus = false,
  ) => (
    <FormField label={label}>
      {(id) => (
        <input
          id={id}
          type="text"
          className="input"
          data-testid={`dictionary-new-${field}`}
          value={value}
          placeholder={placeholder}
          autoFocus={autoFocus}
          onChange={(event) => {
            set(event.target.value);
            setError(null);
          }}
        />
      )}
    </FormField>
  );

  return (
    <form data-testid="dictionary-new-form" onSubmit={submit}>
      <div className="form-fields">
        {input(
          'name',
          '이름',
          name,
          (next) => {
            setName(next);
            setWay(null);
          },
          undefined,
          initial === '',
        )}
        {kind === 'word' && (
          <>
            {input(
              'abbreviation',
              '약어',
              second,
              setSecond,
              '예: CUST',
              initial !== '',
            )}
            {input('english', '영문명', englishName, setEnglishName)}
          </>
        )}
        {kind === 'domain' &&
          input(
            'type',
            '논리 타입',
            second,
            setSecond,
            '예: string(100)',
            initial !== '',
          )}
        {kind === 'term' && (
          <>
            <div className="form-field">
              <span className="field-label">단어 조합</span>
              <WordChain
                words={(chosen?.words ?? []).map(
                  (id) => byId.get(id) ?? { name: id },
                )}
                result={chosen?.physicalName}
              />
              {unmatched.length > 0 && (
                <p className="panel-empty" data-testid="term-unmatched">
                  사전에 없는 단어: {[...new Set(unmatched)].join(', ')}
                </p>
              )}
            </div>
            {(ways.length > 1 || lost) && (
              <FormField label="다른 조합">
                {(id) => (
                  <select
                    id={id}
                    className="select"
                    data-testid="dictionary-new-way"
                    value={chosen?.words.join(' ') ?? ''}
                    onChange={(event) => {
                      setWay(event.target.value);
                      setError(null);
                    }}
                  >
                    {lost && <option value="">다시 고르세요</option>}
                    {ways.map(({ words, physicalName }) => (
                      <option key={words.join(' ')} value={words.join(' ')}>
                        {words
                          .map((each) => {
                            const word = byId.get(each);
                            return `${word?.name ?? each}(${word?.abbreviation ?? each})`;
                          })
                          .join(' + ')}
                        {physicalName === undefined ? '' : ` → ${physicalName}`}
                      </option>
                    ))}
                  </select>
                )}
              </FormField>
            )}
            <FormField label="도메인">
              {(id) => (
                <select
                  id={id}
                  className="select"
                  data-testid="dictionary-new-domain"
                  value={domain}
                  onChange={(event) => setDomain(event.target.value)}
                >
                  <option value="">없음</option>
                  {domainsOf(model).map((each) => (
                    <option key={each.id} value={each.id}>
                      {each.name}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
          </>
        )}
      </div>
      {error !== null && (
        <p
          className="field-error"
          role="alert"
          data-testid="dictionary-new-error"
        >
          {error}
        </p>
      )}
      <div className="form-actions">
        <button
          type="submit"
          className="button primary"
          data-testid="dictionary-create"
          aria-disabled={editable ? undefined : true}
        >
          만들기
        </button>
        <button
          type="button"
          className="button"
          onClick={() => open(kind, null)}
        >
          취소
        </button>
      </div>
    </form>
  );
}
