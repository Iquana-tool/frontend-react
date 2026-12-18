import React, { useEffect, useState } from 'react';
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { fetchObjectSortOptions } from '../../../../api/objectQuery';

/** The grid order from the URL's `sort` param; anything unreadable means "by image". */
export const readSort = (searchParams) => {
  try {
    const parsed = JSON.parse(searchParams.get('sort') || 'null');
    return parsed && typeof parsed.method === 'string' ? parsed : null;
  } catch {
    return null;
  }
};

const selectClass = 'px-2 py-1 text-xs border border-ln2 rounded-md bg-p1 text-t1 focus:ring-2 focus:ring-ac focus:border-transparent';

/**
 * How the object grid is ordered: by image, by a measurement (any metric or derived
 * metric), or by one of the review queue's methods for objects (hierarchy, confidence,
 * uncertainty), optionally taking turns over a metadata key -- the review queue's own
 * sorting, so a grid and a review session started from it come in the same order.
 */
const SortControl = ({ datasetId, sort, catalog, onChange }) => {
  const [options, setOptions] = useState([]);
  useEffect(() => {
    fetchObjectSortOptions(datasetId).then((r) => setOptions(r.options || [])).catch(() => setOptions([]));
  }, [datasetId]);

  const current = sort || { method: 'as_listed' };
  const option = options.find((o) => o.key === current.method);
  const directions = option?.directions || ['ascending'];
  const direction = current.direction || directions[0];
  const change = (patch) => {
    const next = { ...current, ...patch };
    if (next.method === 'as_listed' && !next.balance_by) onChange(null);
    else onChange(next);
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-t2">
      <span className="text-t3">Order</span>
      <select className={selectClass} aria-label="Order by" value={current.method}
              title={option?.descriptions?.[direction]}
              onChange={(e) => change({ method: e.target.value, direction: null,
                                        metric: e.target.value === 'measurement' ? (current.metric || 'area') : null })}>
        {(options.length ? options : [{ key: 'as_listed', label: 'By image' }]).map((o) => (
          <option key={o.key} value={o.key}>{o.label}</option>
        ))}
      </select>
      {current.method === 'measurement' && (
        <select className={selectClass} aria-label="Measurement" value={current.metric || 'area'}
                onChange={(e) => change({ metric: e.target.value })}>
          {catalog.metrics.filter((m) => (m.value_dim || 1) === 1).map((m) => (
            <option key={m.key} value={m.key}>{m.name || m.key}</option>
          ))}
          {catalog.derived.map((d) => <option key={d.key} value={d.key}>{d.name || d.key}</option>)}
        </select>
      )}
      {directions.length > 1 && (
        <button type="button" className="p-1 rounded hover:bg-hv" aria-label={`Sort ${direction === 'ascending' ? 'descending' : 'ascending'}`}
                title={option?.descriptions?.[direction === 'ascending' ? 'descending' : 'ascending']}
                onClick={() => change({ direction: direction === 'ascending' ? 'descending' : 'ascending' })}>
          {direction === 'ascending' ? <ArrowUpNarrowWide className="w-4 h-4" /> : <ArrowDownWideNarrow className="w-4 h-4" />}
        </button>
      )}
      {catalog.metadata.length > 0 && (
        <select className={selectClass} aria-label="Take turns by" value={current.balance_by || ''}
                title="Take turns between the values of a metadata key, e.g. one object of each site in turn"
                onChange={(e) => change({ balance_by: e.target.value || null })}>
          <option value="">No turns</option>
          {catalog.metadata.map((m) => <option key={m.key} value={m.key}>turns by {m.key}</option>)}
        </select>
      )}
    </span>
  );
};

export default SortControl;
