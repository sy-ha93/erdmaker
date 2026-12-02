import { useMemo } from 'react';
import { filterOptions } from '../view/filter';
import { useApp } from './store-context';

/** The schema filter (FR-11); not shown when the model has no schema. */
export function SchemaFilter() {
  const model = useApp((state) => state.loaded?.model);
  const filter = useApp((state) => state.schemaFilter);
  const setSchemaFilter = useApp((state) => state.setSchemaFilter);
  const options = useMemo(
    () => (model === undefined ? [] : filterOptions(model)),
    [model],
  );
  if (options.length === 0) return null;
  // Options go by place: a schema may be named anything, "" included.
  const at = Math.max(
    0,
    options.findIndex((option) => option.value === filter),
  );
  return (
    <select
      className="schema-filter"
      data-testid="schema-filter"
      aria-label="스키마"
      value={String(at)}
      onChange={(event) =>
        setSchemaFilter(options[Number(event.target.value)].value)
      }
    >
      {options.map((option, index) => (
        <option key={index} value={String(index)}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
