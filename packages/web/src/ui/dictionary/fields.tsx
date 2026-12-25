import { decomposeTerm, type ReadonlyModel } from '@erdmaker/core';
import {
  dbmsNames,
  domainsOf,
  domainTypeEdit,
  listEdit,
  listText,
  physicalTypeEdit,
  textEdit,
  updateCommand,
  wordsOf,
  type Domain,
  type Term,
  type Word,
} from '../../view/dictionary';
import { logicalTypeText } from '../../view/types';
import { Check } from '../right/Check';
import { canEdit } from '../right/editable';
import { ChoiceField, FormField } from '../right/EntityForm';
import { useApp } from '../store-context';
import { ItemField } from './ItemField';

export function WordFields({ word }: { word: Word }) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const text = (
    field: 'name' | 'abbreviation' | 'englishName' | 'definition',
    label: string,
  ) => (
    <ItemField
      field={field}
      label={label}
      value={word[field] ?? ''}
      area={field === 'definition'}
      toEdit={(next) =>
        textEdit('word', word.id, field, word[field] ?? '', next)
      }
    />
  );
  const list = (field: 'synonyms' | 'forbiddenWords', label: string) => (
    <ItemField
      field={field}
      label={label}
      value={listText(word[field])}
      placeholder="쉼표로 나눕니다"
      toEdit={(next) => listEdit('word', word.id, field, word[field], next)}
    />
  );
  return (
    <>
      {text('name', '단어')}
      {text('abbreviation', '약어')}
      {text('englishName', '영문명')}
      <FormField label="분류어(용어의 끝에 오는 단어)">
        {(id) => (
          <Check
            id={id}
            data-testid="dictionary-field-classifier"
            checked={word.classifier === true}
            locked={!editable}
            onToggle={(on) =>
              void execute(
                updateCommand(
                  'word',
                  word.id,
                  on
                    ? { set: { classifier: true } }
                    : { unset: ['classifier'] },
                ),
              )
            }
          />
        )}
      </FormField>
      {list('synonyms', '이음동의어')}
      {list('forbiddenWords', '금칙어')}
      {text('definition', '정의')}
    </>
  );
}

const domainOptions = (
  model: ReadonlyModel,
  value: string,
): (readonly [string, string])[] => {
  const domains = domainsOf(model);
  return [
    ['', '없음'],
    ...domains.map(({ id, name }) => [id, name] as const),
    ...(value === '' || domains.some(({ id }) => id === value)
      ? []
      : [[value, value] as const]),
  ];
};

export function TermFields({
  model,
  term,
}: {
  model: ReadonlyModel;
  term: Term;
}) {
  const text = (
    field: 'name' | 'physicalName' | 'definition',
    label: string,
  ) => (
    <ItemField
      field={field}
      label={label}
      value={term[field] ?? ''}
      area={field === 'definition'}
      toEdit={(next) =>
        textEdit('term', term.id, field, term[field] ?? '', next)
      }
    />
  );
  return (
    <>
      {text('name', '용어')}
      <TermWords model={model} term={term} />
      {text('physicalName', '물리명')}
      <FormField label="도메인">
        {(id) => (
          <ChoiceField
            id={id}
            testId="dictionary-field-domain"
            label="도메인"
            value={term.domain ?? ''}
            options={domainOptions(model, term.domain ?? '')}
            onChoose={(domain) =>
              updateCommand(
                'term',
                term.id,
                domain === '' ? { unset: ['domain'] } : { set: { domain } },
              )
            }
          />
        )}
      </FormField>
      <ItemField
        field="synonyms"
        label="이음동의어"
        value={listText(term.synonyms)}
        placeholder="쉼표로 나눕니다"
        toEdit={(next) =>
          listEdit('term', term.id, 'synonyms', term.synonyms, next)
        }
      />
      {text('definition', '정의')}
    </>
  );
}

/** The most ways to make the name offered. */
const WAY_LIMIT = 5;

/** The words as they make the physical name, and the other ways to make the name. */
function TermWords({ model, term }: { model: ReadonlyModel; term: Term }) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const byId = new Map(wordsOf(model).map((word) => [word.id, word]));
  const now = (term.words ?? []).join(' ');
  const { candidates, unmatched } = decomposeTerm(model, term.name);
  // Its own words may no longer make its name, and still say what it is abbreviated to.
  const abbreviations = (term.words ?? []).map(
    (id) => byId.get(id)?.abbreviation,
  );
  const own =
    abbreviations.length > 0 &&
    abbreviations.every((part) => part !== undefined)
      ? [{ words: term.words!, physicalName: abbreviations.join('_') }]
      : [];
  const ways = [
    ...own,
    ...candidates.filter(
      ({ words }) => own.length === 0 || words.join(' ') !== now,
    ),
  ]
    .filter(
      ({ words, physicalName }) =>
        words.join(' ') !== now ||
        (physicalName !== undefined && physicalName !== term.physicalName),
    )
    .slice(0, WAY_LIMIT);
  return (
    <div className="form-field">
      <span className="field-label">단어 조합</span>
      <WordChain
        words={(term.words ?? []).map(
          (id) => byId.get(id) ?? { name: id, abbreviation: undefined },
        )}
        result={term.physicalName}
      />
      {unmatched.length > 0 && (
        <p className="panel-empty" data-testid="term-unmatched">
          사전에 없는 단어: {[...new Set(unmatched)].join(', ')}
        </p>
      )}
      {ways.map(({ words, physicalName }, n) => (
        <button
          key={words.join(' ')}
          type="button"
          className="button small dictionary-way"
          data-testid={`term-way-${n}`}
          aria-disabled={editable ? undefined : true}
          onClick={() => {
            if (!editable) return;
            void execute(
              updateCommand('term', term.id, {
                set: {
                  words,
                  ...(physicalName === undefined ? {} : { physicalName }),
                },
              }),
            );
          }}
        >
          이 조합으로: {words.map((id) => byId.get(id)?.name ?? id).join(' + ')}
          {physicalName !== undefined && ` → ${physicalName}`}
        </button>
      ))}
    </div>
  );
}

/** `고객 CUST + 번호 NO → CUST_NO`. */
export function WordChain({
  words,
  result,
}: {
  words: readonly { name: string; abbreviation?: string }[];
  result: string | undefined;
}) {
  if (words.length === 0) {
    return (
      <p className="panel-empty" data-testid="term-chain">
        이어 둔 단어 없음
      </p>
    );
  }
  return (
    <p className="word-chain" data-testid="term-chain">
      {words.map((word, n) => (
        <span key={n} className="word-link">
          {n > 0 && <span aria-hidden="true">+</span>}
          <span className="word-tile">
            <span>{word.name}</span>
            <span className="mono">{word.abbreviation ?? '약어 없음'}</span>
          </span>
        </span>
      ))}
      <span aria-hidden="true">→</span>
      <span className="word-tile mono">{result ?? '물리명 없음'}</span>
    </p>
  );
}

export function DomainFields({
  model,
  domain,
}: {
  model: ReadonlyModel;
  domain: Domain;
}) {
  const text = (field: 'name' | 'category' | 'definition', label: string) => (
    <ItemField
      field={field}
      label={label}
      value={domain[field] ?? ''}
      area={field === 'definition'}
      toEdit={(next) =>
        textEdit('domain', domain.id, field, domain[field] ?? '', next)
      }
    />
  );
  return (
    <>
      {text('name', '도메인')}
      {text('category', '분류')}
      <ItemField
        field="type"
        label="논리 타입"
        value={logicalTypeText(domain.type)}
        toEdit={(next) => domainTypeEdit(model, domain, next)}
      />
      {dbmsNames(model, domain).map((dbms) => (
        <ItemField
          key={dbms}
          field={`type-${dbms}`}
          label={`${dbms} 타입`}
          value={domain.physicalTypes?.[dbms] ?? ''}
          placeholder="비우면 논리 타입에서 정합니다"
          toEdit={(next) => physicalTypeEdit(domain, dbms, next)}
        />
      ))}
      {domain.validValues !== undefined && (
        <FormField label="허용값">
          <span data-testid="domain-values">
            {domain.validValues
              .map(({ value, meaning }) =>
                meaning === undefined
                  ? String(value)
                  : `${String(value)} ${meaning}`,
              )
              .join(', ')}
          </span>
        </FormField>
      )}
      {text('definition', '정의')}
    </>
  );
}
