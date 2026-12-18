/**
 * Object retrieval: pages of objects matching a query, and crops of single objects.
 *
 * The query is the backend's `ObjectQuery` (app/services/object_query.py): label ids,
 * conditions on attributes, image metadata, measured and derived metrics and child
 * counts, relationships, and the two scope switches.
 */
import { handleApiError, getAuthHeaders } from "./util";
import { API_BASE_URL } from "./config";

/**
 * One page of the objects matching `query`.
 * @returns {Promise<{total:number, offset:number, limit:number, label_counts:Object<string,number>,
 *   scale_status:Object, units:Object<string,string>, items:Array<{id, image_id, file_name, label_id,
 *   label, parent_id, mask_id, bbox:number[], image_size:number[], crop_version:string, values:Object}>,
 *   index: ?Array<{id, label_id, image_id, mask_id}>}>} - `index` (every match, in grid order) only with includeIndex.
 */
export const queryObjectsPage = async (datasetId, query,
  { limit = 60, offset = 0, sort = null, includeIndex = false } = {}, signal) =>
  handleApiError(await fetch(`${API_BASE_URL}/scene-graph/dataset/${datasetId}/objects/page`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ query, limit, offset, ...(sort ? { sort } : {}), include_index: includeIndex }),
    signal,
  }));

/** The matching objects as a CSV file (the export table), downloaded by the browser. */
export const downloadObjectsCsv = async (datasetId, query) => {
  const response = await fetch(`${API_BASE_URL}/scene-graph/dataset/${datasetId}/objects/query?format=csv`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(query),
  });
  if (!response.ok) await handleApiError(response);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `objects_dataset_${datasetId}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const objectCropUrl = (contourId, { size = 256, version, color } = {}) => {
  const params = new URLSearchParams({ size: String(size) });
  if (version) params.set("v", version);
  if (color) params.set("color", color.replace("#", ""));
  return `${API_BASE_URL}/contours/${contourId}/crop?${params.toString()}`;
};

// Crops already received, keyed by object id + crop version + colour, so paging back
// (or returning to the grid) shows them at once. Data URLs of a few KiB each; the
// oldest go once there are more than the cap.
const CROP_CACHE_CAP = 600;
const cropCache = new Map();
const cropKey = (item, color) => `${item.id}:${item.crop_version}:${color || ""}`;

const remember = (key, src) => {
  cropCache.delete(key);
  cropCache.set(key, src);
  while (cropCache.size > CROP_CACHE_CAP) cropCache.delete(cropCache.keys().next().value);
};

/** A crop this session already received, or undefined. */
export const cachedObjectCrop = (item, color) => cropCache.get(cropKey(item, color));

/**
 * Stream the crops of `items` (page items, with `id` and `crop_version`), calling
 * `onCrop(id, {src} | {error})` for each as soon as it arrives. One request for the
 * whole page: the server renders in parallel and sends each crop when it is done.
 * Crops already in the cache are reported right away and not requested again.
 *
 * @param {Object<number,string>} [colors] - Outline colour per object id.
 */
export const streamObjectCrops = async (datasetId, items, onCrop, { size = 256, colors = {}, signal } = {}) => {
  const missing = [];
  for (const item of items) {
    const cached = cachedObjectCrop(item, colors[item.id]);
    if (cached) onCrop(item.id, { src: cached });
    else missing.push(item);
  }
  if (missing.length === 0) return;
  const byId = new Map(missing.map((item) => [item.id, item]));
  const response = await fetch(`${API_BASE_URL}/scene-graph/dataset/${datasetId}/objects/crops`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      ids: missing.map((item) => item.id),
      size,
      colors: Object.fromEntries(missing.filter((i) => colors[i.id]).map((i) => [i.id, colors[i.id]])),
    }),
    signal,
  });
  if (!response.ok) await handleApiError(response);

  const handle = (line) => {
    if (!line.trim()) return;
    const message = JSON.parse(line);
    const item = byId.get(message.id);
    if (message.src && item) remember(cropKey(item, colors[item.id]), message.src);
    onCrop(message.id, message.src ? { src: message.src } : { error: message.error || "No crop." });
  };

  // Newline-delimited JSON: hand on every complete line as it arrives.
  if (!response.body?.getReader) {
    (await response.text()).split("\n").forEach(handle);
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    lines.forEach(handle);
  }
  handle(buffer + decoder.decode());
};

/**
 * A sentence ("coral fragments of species X with at least 50 polyps") as an object query.
 * Nothing is run; the answer is shown as editable filters.
 * @param {Object|null} current - The query shown now, so "only from site Flat" refines it.
 * @returns {Promise<{query:Object, paraphrase:string, notes:string[]}>}
 */
export const translateObjectQuery = async (datasetId, text, current = null) =>
  handleApiError(await fetch(`${API_BASE_URL}/scene-graph/dataset/${datasetId}/objects/translate`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ text, current }),
  }));

/**
 * The images a query selects (no label: by image conditions and the objects they hold),
 * and the matching objects per label for the label chips.
 * @returns {Promise<{image_ids:number[], total:number, label_counts:Object<string,number>, units:Object}>}
 */
export const matchImages = async (datasetId, query, signal) =>
  handleApiError(await fetch(`${API_BASE_URL}/scene-graph/dataset/${datasetId}/images/match`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(query),
    signal,
  }));

/** Save a selection (objects and/or images) so the quantification pages can be scoped to it. */
export const saveSelection = async (datasetId, { contourIds = [], imageIds = [] }) =>
  handleApiError(await fetch(`${API_BASE_URL}/datasets/${datasetId}/selections`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ contour_ids: contourIds, image_ids: imageIds }),
  }));

/** @returns {Promise<{id, contour_ids:number[], image_ids:number[], touched_image_ids:number[]}>} */
export const getSelection = async (datasetId, selectionId) =>
  handleApiError(await fetch(`${API_BASE_URL}/datasets/${datasetId}/selections/${selectionId}`,
    { headers: getAuthHeaders() }));

const postBatch = async (datasetId, action, body) =>
  handleApiError(await fetch(`${API_BASE_URL}/datasets/${datasetId}/objects/${action}`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  }));

/** Accept (approve) the objects. @returns {Promise<{approved:number[], skipped:number[]}>} */
export const approveObjects = (datasetId, contourIds) => postBatch(datasetId, "approve", { contour_ids: contourIds });

/** Send the objects back to their annotators with one reason. */
export const sendBackObjects = (datasetId, contourIds, reason, note = null) =>
  postBatch(datasetId, "send-back", { contour_ids: contourIds, reason, note });

/** Remove the objects (a reviewer's reject). @returns {Promise<{deleted_ids:number[], skipped:number[]}>} */
export const deleteObjects = (datasetId, contourIds) => postBatch(datasetId, "delete", { contour_ids: contourIds });

/**
 * Put objects (on any images) into one undirected group of a relationship type. With
 * `extend` the first object starts a link: it grows the group of that type it is in.
 */
export const groupObjects = async (datasetId, contourIds, typeName, { extend = false } = {}) =>
  handleApiError(await fetch(`${API_BASE_URL}/scene-graph/dataset/${datasetId}/groups`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ contour_ids: contourIds, type_name: typeName, extend }),
  }));

/** Take objects out of their relationships (of one type, if given). */
export const removeFromRelationships = async (datasetId, contourIds, typeName = null) =>
  handleApiError(await fetch(`${API_BASE_URL}/scene-graph/dataset/${datasetId}/relationships/remove`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ contour_ids: contourIds, type_name: typeName || null }),
  }));

/** The grid's sort choices (by image, by measurement, the review queue's methods). */
export const fetchObjectSortOptions = async (datasetId) =>
  handleApiError(await fetch(`${API_BASE_URL}/scene-graph/dataset/${datasetId}/objects/sort-options`,
    { headers: getAuthHeaders() }));
