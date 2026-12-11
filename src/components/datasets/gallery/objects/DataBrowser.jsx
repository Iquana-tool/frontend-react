import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import {
  downloadObjectsCsv,
  matchImages,
  queryObjectsPage,
  streamObjectCrops,
} from '../../../../api/objectQuery';
import { useObjectQueryCatalog } from '../../../../hooks/useObjectQueryCatalog';
import { usePermissions, Permission } from '../../../../hooks/usePermissions';
import { useGalleryLabels } from '../../../../stores/selectors';
import { getImageStatusCounts } from '../../../../utils/imageStatus';
import { itemMatches } from '../../../../utils/stackItems';
import {
  OBJECT_PAGE_SIZE,
  hasFilters,
  readObjectState,
  toObjectQuery,
  writeObjectState,
} from '../../../../utils/objectQueryState';
import ImageGallery from '../ImageGallery';
import ObjectFilterBar from './ObjectFilterBar';
import ObjectQueryAssistant from './ObjectQueryAssistant';
import ObjectTile from './ObjectTile';
import StatusFilterRow from './StatusFilterRow';
import SelectionBar from './SelectionBar';
import SortControl, { readSort } from './SortControl';

/**
 * The data manager: one filter for images and objects.
 *
 * No label chosen shows whole images and scans, the ones the query selects: image
 * conditions (metadata, workflow status) pick images directly, object conditions pick
 * the images that hold a matching object. A label shows that label's objects as crops.
 * The filter lives in the URL (see utils/objectQueryState), so a view can be shared and
 * reloaded, and the assistant writes the same filter from a sentence.
 *
 * @param {Object} galleryProps - Passed on to the image grid (open, delete, upload...).
 */
const DataBrowser = ({ dataset, images = [], galleryProps = {} }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(() => readObjectState(searchParams), [searchParams]);
  const labels = useGalleryLabels() || [];
  const catalog = useObjectQueryCatalog(dataset?.id);
  const { can } = usePermissions(dataset);
  const showObjects = state.label_ids.length > 0;
  // "Link to object", picked here: the object the link starts from and where to go back.
  const link = searchParams.get('link') ? {
    from: Number(searchParams.get('link')),
    type: searchParams.get('link_type') || 'same_as',
    image: searchParams.get('link_image') || null,
  } : null;
  const cancelLink = () => {
    const params = new URLSearchParams(searchParams);
    ['link', 'link_type', 'link_image'].forEach((key) => params.delete(key));
    setSearchParams(params);
  };
  const sort = useMemo(() => readSort(searchParams), [searchParams]);
  const sortKey = JSON.stringify(sort);
  // Selected objects, across pages: id -> {id, image_id, mask_id, label_id}.
  const [selected, setSelected] = useState(() => new Map());
  const lastClicked = useRef(null);
  // Bumped whenever a pending "select all" answer would no longer fit: the selection was
  // cleared, or the filter, sort or kind changed. An answer from an older epoch is dropped,
  // so a bulk action never reaches objects outside what the user now sees.
  const selectionEpoch = useRef(0);
  // Bumped after an action changed the data, so the grid and the counts reload.
  const [reloadKey, setReloadKey] = useState(0);

  const [match, setMatch] = useState(null);     // {image_ids, label_counts, units}
  const [statusBase, setStatusBase] = useState(null); // image ids under every filter but status
  const [page, setPage] = useState(null);
  const [crops, setCrops] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // The last units seen, so the filter editor shows them even while a request runs.
  const unitsRef = useRef({});

  const update = useCallback((changes) => {
    // Any change to the filter starts again at the first page.
    const next = { ...state, ...changes, page: 'page' in changes ? changes.page : 0 };
    setSearchParams(writeObjectState(searchParams, next));
  }, [state, searchParams, setSearchParams]);

  const queryKey = JSON.stringify(toObjectQuery(state));

  const setSort = useCallback((next) => {
    const params = writeObjectState(searchParams, { ...state, page: 0 });
    if (next) params.set('sort', JSON.stringify(next));
    else params.delete('sort');
    setSearchParams(params);
  }, [searchParams, setSearchParams, state]);

  const clearSelection = useCallback(() => {
    selectionEpoch.current += 1;
    setSelected(new Map());
    lastClicked.current = null;
  }, []);

  // A selection is of one kind: switching between images and objects starts afresh.
  useEffect(() => { clearSelection(); }, [showObjects, clearSelection]);
  // A new filter or sort makes a pending "select all" stale (the selection itself stays).
  useEffect(() => { selectionEpoch.current += 1; }, [queryKey, sortKey]);

  const toggleSelected = useCallback((item, event) => {
    const items = page?.items || [];
    const index = items.findIndex((i) => i.id === item.id);
    // Read before the updater runs: it runs later, after the anchor below has moved on.
    const anchor = lastClicked.current;
    setSelected((current) => {
      const next = new Map(current);
      const entry = (i) => ({ id: i.id, image_id: i.image_id, mask_id: i.mask_id, label_id: i.label_id });
      if (event?.shiftKey && anchor != null && index >= 0) {
        const [from, to] = [anchor, index].sort((a, b) => a - b);
        items.slice(from, to + 1).forEach((i) => next.set(i.id, entry(i)));
      } else if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.set(item.id, entry(item));
      }
      return next;
    });
    lastClicked.current = index;
  }, [page]);

  const selectAllMatching = useCallback(async () => {
    const epoch = selectionEpoch.current;
    try {
      const result = await queryObjectsPage(dataset.id, JSON.parse(queryKey),
        { limit: 1, offset: 0, sort, includeIndex: true });
      if (epoch !== selectionEpoch.current) return;
      setSelected(new Map((result.index || []).map((e) => [e.id, e])));
    } catch (err) {
      if (epoch !== selectionEpoch.current) return;
      setError(err?.message || 'Could not select every match.');
    }
  }, [dataset?.id, queryKey, sort]);
  // Which images the query selects, and the objects per label for the chips. Always
  // asked, without the labels: the Images chip counts images whatever label is chosen.
  const imageQueryKey = JSON.stringify(toObjectQuery({ ...state, label_ids: [] }));

  useEffect(() => {
    if (!dataset?.id) return undefined;
    const controller = new AbortController();
    matchImages(dataset.id, JSON.parse(imageQueryKey), controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        unitsRef.current = result.units || unitsRef.current;
        setMatch(result);
        setError(null);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        setError(err?.message || 'The filter could not be applied.');
      });
    return () => controller.abort();
  }, [dataset?.id, imageQueryKey, images, reloadKey]);

  // The status chips count the images every other filter leaves, so a chip's number is
  // what picking it would show. Without a status condition that is the match itself.
  const baseState = { ...state, label_ids: [], where: state.where.filter((c) => c.image_status == null) };
  const baseQueryKey = JSON.stringify(toObjectQuery(baseState));
  const hasStatus = baseState.where.length !== state.where.length;
  useEffect(() => {
    if (!dataset?.id || !hasStatus || !hasFilters(baseState)) {
      setStatusBase(null);
      return undefined;
    }
    const controller = new AbortController();
    matchImages(dataset.id, JSON.parse(baseQueryKey), controller.signal)
      .then((result) => { if (!controller.signal.aborted) setStatusBase(new Set(result.image_ids)); })
      .catch(() => {});
    return () => controller.abort();
    // baseState is derived from baseQueryKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset?.id, baseQueryKey, hasStatus, images]);

  useEffect(() => {
    if (!dataset?.id || !showObjects) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    queryObjectsPage(dataset.id, JSON.parse(queryKey),
      { limit: OBJECT_PAGE_SIZE, offset: state.page * OBJECT_PAGE_SIZE, sort }, controller.signal)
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
    // sort is read from sortKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset?.id, queryKey, sortKey, state.page, showObjects, reloadKey]);

  // Without any filter every image shows, even before the first answer arrives.
  const visibleIds = useMemo(() => {
    const imageFilter = hasFilters({ ...state, label_ids: [] });
    if (!imageFilter || !match) return null;
    return new Set(match.image_ids);
  }, [state, match]);
  const imageCount = useMemo(
    () => images.filter((item) => itemMatches(item, visibleIds)).length,
    [images, visibleIds]
  );
  const statusItems = useMemo(() => {
    if (!hasFilters(baseState)) return images;
    const base = hasStatus ? statusBase : visibleIds;
    return base ? images.filter((item) => itemMatches(item, base)) : images;
    // baseState is derived from baseQueryKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images, baseQueryKey, hasStatus, statusBase, visibleIds]);
  const statusCounts = useMemo(() => getImageStatusCounts(statusItems), [statusItems]);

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

  const units = (showObjects ? page?.units : match?.units) || unitsRef.current;
  const total = page?.total ?? 0;
  const first = total === 0 ? 0 : state.page * OBJECT_PAGE_SIZE + 1;
  const last = Math.min(total, (state.page + 1) * OBJECT_PAGE_SIZE);
  const lastPage = Math.max(0, Math.ceil(total / OBJECT_PAGE_SIZE) - 1);

  return (
    <div className="h-full flex flex-col">
      <div className="px-3 sm:px-4 py-3 border-b border-ln space-y-2.5">
        {link && (
          <div role="status" className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg bg-acS text-ac text-xs">
            <span>
              Linking object <strong>#{link.from}</strong> as <span className="font-mono">{link.type}</span>:
              pick a label, select the objects to link it with, then press <strong>Link to #{link.from}</strong>.
            </span>
            <button type="button" onClick={cancelLink} className="ml-auto font-medium hover:underline">Cancel</button>
          </div>
        )}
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
          labelCounts={(showObjects ? page?.label_counts : match?.label_counts) || match?.label_counts}
          imageCount={imageCount}
          catalog={catalog}
          units={units}
          onChange={update}
          statusRow={(
            <StatusFilterRow
              where={state.where}
              counts={statusCounts}
              totalCount={statusItems.length}
              onChange={(where) => update({ where })}
            />
          )}
          onDownload={showObjects && can(Permission.EXPORT_QUANTIFICATION)
            ? () => downloadObjectsCsv(dataset.id, toObjectQuery(state)).catch((e) => setError(e.message))
            : undefined}
        />
        {error && (
          <div role="alert" className="px-3 py-2 rounded-lg bg-errBg text-err text-xs">{error}</div>
        )}
      </div>

      {!showObjects ? (
        <div className="flex-1 overflow-hidden">
          <ImageGallery images={images} dataset={dataset} visibleIds={visibleIds} {...galleryProps}
                        onImagesUpdated={() => { galleryProps.onImagesUpdated?.(); setReloadKey((k) => k + 1); }} />
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
        {selected.size > 0 && (
          <SelectionBar
            dataset={dataset}
            kind="objects"
            items={[...selected.values()]}
            totalMatching={total}
            onSelectAll={selectAllMatching}
            onClear={clearSelection}
            onChanged={() => setReloadKey((k) => k + 1)}
            link={link}
          />
        )}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs text-t2">
            <span className="inline-flex items-center gap-2">
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {page ? (total === 0 ? 'No objects match.' : `${first}–${last} of ${total} objects`) : 'Loading objects…'}
              {page?.scale_status?.display_unit && total > 0 && (
                <span className="text-t3">· measurements in {page.scale_status.display_unit}</span>
              )}
            </span>
            <SortControl datasetId={dataset.id} sort={sort} catalog={catalog} onChange={setSort} />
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

          <div className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 2xl:grid-cols-10 gap-2 sm:gap-3 ${loading ? 'opacity-60' : ''}`}>
            {(page?.items || []).map((item) => (
              <ObjectTile
                key={item.id}
                item={item}
                crop={crops[item.id]}
                units={page.units}
                highlight={highlight}
                onOpen={openObject}
                selected={selected.has(item.id)}
                onSelect={toggleSelected}
              />
            ))}
          </div>
        </div>
        </div>
      )}
    </div>
  );
};

export default DataBrowser;
