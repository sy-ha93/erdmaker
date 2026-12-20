import { normalizeQuery } from '../view/search';
import { CloseIcon } from './icons';
import { useApp } from './store-context';

/** The search box (FR-11): `Escape` empties it. */
export function SearchBox() {
  const query = useApp((state) => state.query);
  const setQuery = useApp((state) => state.setQuery);
  return (
    <div className="search-box">
      <input
        className="search-input"
        data-testid="search-input"
        aria-label="검색"
        placeholder="엔터티·속성 검색"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setQuery('');
        }}
      />
      {normalizeQuery(query) !== '' && (
        <button
          type="button"
          className="button search-clear"
          data-testid="search-clear"
          aria-label="검색어 지우기"
          title="검색어 지우기"
          onClick={() => setQuery('')}
        >
          <CloseIcon />
        </button>
      )}
    </div>
  );
}
