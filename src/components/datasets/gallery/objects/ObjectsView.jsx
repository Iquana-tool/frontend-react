import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { downloadObjectsCsv, queryObjectsPage, streamObjectCrops } from '../../../../api/objectQuery';
import { useObjectQueryCatalog } from '../../../../hooks/useObjectQueryCatalog';
import { usePermissions, Permission } from '../../../../hooks/usePermissions';
import { useGalleryLabels } from '../../../../stores/selectors';
import {
  OBJECT_PAGE_SIZE,
  readObjectState,
  toObjectQuery,
  writeObjectState,
} from '../../../../utils/objectQueryState';
import ObjectFilterBar from './ObjectFilterBar';
import ObjectQueryAssistant from './ObjectQueryAssistant';
import ObjectTile from './ObjectTile';

/**
 * The data manager's object view: single objects instead of whole images.
 *
 * The filter lives in the URL (see utils/objectQueryState), so a view can be shared and
 * reloaded. Each change asks the backend for one page (ids, boxes, values), then streams
 * that page's crops in one request; each tile fills in as its crop arrives.
 */
const ObjectsView = ({ dataset }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(() => readObjectState(searchParams), [searchParams]);
  const labels = useGalleryLabels() || [];
  const catalog = useObjectQueryCatalog(dataset?.id);
  const { can } = usePermissions(dataset);

  const [page, setPage] = useState(null);
  const [crops, setCrops] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // The last units seen, so the filter editor shows them even while a page loads.
  const unitsRef = useRef({});

  const update = useCallback((changes) => {
    // Any change to the filter starts again at the first page.
    const next = { ...state, ...changes, page: 'page' in changes ? changes.page : 0 };
    setSearchParams(writeObjectState(searchParams, next));
  }, [state, searchParams, setSearchParams]);

  const queryKey = JSON.stringify(toObjectQuery(state));

  useEffect(() => {
    if (!dataset?.id) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    queryObjectsPage(dataset.id, JSON.parse(queryKey),
      { limit: OBJECT_PAGE_SIZE, offset: state.page * OBJECT_PAGE_SIZE }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        unitsRef.current = result.units || unitsRef.current;
        setPage(result);
        setCrops({});
        setLoading(false);
        return streamObjectCrops(dataset.id, result.items, (id, crop) => {
          if (!controller.signal.aborted) setCrops((current) => ({ ...current, [id]: crop }));
        }, { signal: controller.signal });
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        console.error('Object query failed:', err);
        setError(err?.message || 'The objects could not be loaded.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [dataset?.id, queryKey, state.page]);

  const openObject = (item) => {
    navigate(`/dataset/${dataset.id}/annotate/${item.image_id}?object=${item.id}`);
  };

  // Values the filters are about are shown on each tile, so a threshold can be checked.
  const highlight = useMemo(() => state.where.flatMap((c) => {
    if (c.metric && !c.component) return [{ key: c.metric, label: c.metric }];
    if (c.derived) return [{ key: c.derived, label: catalog.derived.find((d) => d.key === c.derived)?.name || c.derived }];
    if (c.attribute) return [{ key: `attr_${c.attribute}`, label: c.attribute }];
    return [];
  }), [state.where, catalog.derived]);

  const total = page?.total ?? 0;
  const first = total === 0 ? 0 : state.page * OBJECT_PAGE_SIZE + 1;
  const last = Math.min(total, (state.page + 1) * OBJECT_PAGE_SIZE);
  const lastPage = Math.max(0, Math.ceil(total / OBJECT_PAGE_SIZE) - 1);

  return (
    <div className="h-full flex flex-col">
      <div className="px-3 sm:px-4 py-3 border-b border-ln space-y-3">
        <ObjectQueryAssistant
          dataset={dataset}
          currentQuery={toObjectQuery(state)}
          onQuery={(query) => update({
            label_ids: query.label_ids || [],
            where: query.where || [],
            related: query.related || [],
            exclude_unreviewed: Boolean(query.exclude_unreviewed),
            exclude_not_fully_annotated: Boolean(query.exclude_not_fully_annotated),
          })}
        />
        <ObjectFilterBar
          state={state}
          labels={labels}
          labelCounts={page?.label_counts}
          catalog={catalog}
          units={page?.units || unitsRef.current}
          onChange={update}
          onDownload={can(Permission.EXPORT_QUANTIFICATION)
            ? () => downloadObjectsCsv(dataset.id, toObjectQuery(state)).catch((e) => setError(e.message))
            : undefined}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="flex items-center justify-between mb-3 text-xs text-t2">
          <span className="inline-flex items-center gap-2">
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {page ? (total === 0 ? 'No objects match.' : `${first}–${last} of ${total} objects`) : 'Loading objects…'}
            {page?.scale_status?.display_unit && total > 0 && (
              <span className="text-t3">· measurements in {page.scale_status.display_unit}</span>
            )}
          </span>
          {total > OBJECT_PAGE_SIZE && (
            <span className="inline-flex items-center gap-1">
              <button type="button" aria-label="Previous page" disabled={state.page === 0}
                      onClick={() => update({ page: state.page - 1 })}
                      className="p-1 rounded hover:bg-hv disabled:opacity-30">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span>Page {state.page + 1} of {lastPage + 1}</span>
              <button type="button" aria-label="Next page" disabled={state.page >= lastPage}
                      onClick={() => update({ page: state.page + 1 })}
                      className="p-1 rounded hover:bg-hv disabled:opacity-30">
                <ChevronRight className="w-4 h-4" />
              </button>
            </span>
          )}
        </div>

        {error && (
          <div role="alert" className="mb-3 px-3 py-2 rounded-lg bg-errBg text-err text-xs">{error}</div>
        )}

        <div className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 2xl:grid-cols-10 gap-2 sm:gap-3 ${loading ? 'opacity-60' : ''}`}>
          {(page?.items || []).map((item) => (
            <ObjectTile
              key={item.id}
              item={item}
              crop={crops[item.id]}
              units={page.units}
              highlight={highlight}
              onOpen={openObject}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default ObjectsView;
