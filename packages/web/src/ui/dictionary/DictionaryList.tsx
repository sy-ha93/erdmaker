import { useMemo, useState } from 'react';
import {
  dictionaryRows,
  KIND_LABEL,
  type DictionaryKind,
} from '../../view/dictionary';
import { canEdit } from '../right/editable';
import { Segment } from '../Segment';
import { useApp } from '../store-context';

const KINDS: DictionaryKind[] = ['word', 'term', 'domain'];

/** The most rows drawn at once; the search finds the rest. */
const ROW_LIMIT = 300;

/** The left panel's dictionary tab (F13): a kind, a search, its items and a new one. */
export function DictionaryList() {
  const model = useApp((state) => state.loaded?.model);
  const { kind, item } = useApp((state) => state.dictionary);
  const open = useApp((state) => state.openDictionary);
  const setDdl = useApp((state) => state.setDdl);
  const editable = useApp(canEdit);
  const [query, setQuery] = useState('');
  const rows = useMemo(
    () => (model === undefined ? [] : dictionaryRows(model, kind, query)),
    [model, kind, query],
  );
  if (model === undefined) return null;
  const chosen = item !== null && 'id' in item ? item.id : undefined;
  const label = KIND_LABEL[kind];
  return (
    <div className="dictionary-list" data-testid="dictionary-list">
      <Segment
        className="radios"
        label="사전 종류"
        prefix="dictionary-kind"
        choices={KINDS.map((each) => ({
          value: each,
          label: KIND_LABEL[each],
        }))}
        value={kind}
        onChoose={(each) => {
          if (each !== kind) open(each, null);
        }}
      />
      <div className="search-box">
        <input
          className="search-input"
          data-testid="dictionary-search"
          aria-label={`${label} 검색`}
          placeholder={`${label} 검색`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setQuery('');
          }}
        />
        <button
          type="button"
          className="button"
          data-testid="dictionary-new"
          aria-disabled={editable ? undefined : true}
          onClick={() => {
            if (editable) open(kind, { create: query.trim() });
          }}
        >
          추가
        </button>
      </div>
      <button
        type="button"
        className="button small"
        data-testid="dictionary-import"
        onClick={() => setDdl('dictionary')}
      >
        엑셀·CSV로 주고받기
      </button>
      {rows.length === 0 && (
        <p className="search-empty" data-testid="dictionary-empty">
          {query.trim() === '' ? `${label} 없음` : '찾은 것이 없습니다'}
        </p>
      )}
      <div className="entity-list">
        {rows.slice(0, ROW_LIMIT).map((row) => (
          <button
            key={row.id}
            type="button"
            className="entity-row"
            data-testid={`dictionary-row-${row.id}`}
            data-selected={row.id === chosen}
            onClick={() => open(kind, { id: row.id })}
          >
            <span className="entity-row-name">{row.name}</span>
            {row.other !== '' && (
              <span className="entity-row-other">{row.other}</span>
            )}
          </button>
        ))}
      </div>
      {rows.length > ROW_LIMIT && (
        <p className="search-more">외 {rows.length - ROW_LIMIT}건</p>
      )}
    </div>
  );
}
