import annotationSession from '../services/annotationSession';
import { getContourId } from './objectUtils';

/** One backend add result in the shape addObjects returns. */
const toAddResult = (result) => {
  if (result?.contour_id != null) return { contourId: result.contour_id };
  if (result?.skipped) return { skipped: true, duplicate: !!result.duplicate };
  return { error: result?.error || 'Not added' };
};

/**
 * Adds several objects in ONE request rather than one per object: the backend
 * saves them in order (each fitted around the ones before it), records one undo
 * step and sends one OBJECT_ADDED with the whole hierarchy, which replaces the
 * object list in one store update. One request per object took a round trip,
 * three hierarchy rebuilds and a canvas re-render each, which made adding a few
 * hundred outlines take minutes.
 *
 * @param {Array<Object>} objects - Each {x, y, label, labelId, parentId,
 *   confidence, modelClass}; coordinates normalized 0-1
 * @param {object} options - Metadata shared by all of them (addedBy, source,
 *   useHierarchy, modelKey)
 * @returns {Promise<Array<Object>>} One result per object, in order:
 *   {contourId} when saved, {skipped, duplicate} when the backend left it out
 *   (it adds no pixels, or duplicates an existing object), {error} when rejected.
 *   Throws when the request as a whole fails.
 */
export async function addObjects(objects, options = {}) {
  if (!objects?.length) return [];
  // One object keeps the single-object request, so it is selected once added (and
  // a backend without bulk add still works for it).
  if (objects.length === 1) {
    const [object] = objects;
    let response;
    try {
      response = await annotationSession.addObject(
        object.x, object.y, object.label ?? null, object.parentId ?? null,
        object.confidence ?? 1.0, object.labelId ?? null,
        { ...options, ...(object.modelClass ? { modelClass: object.modelClass } : {}) }
      );
    } catch (error) {
      return [{ error: error?.message || 'Failed to add as object' }];
    }
    if (response?.data?.skipped) return [toAddResult(response.data)];
    const contourId = response?.data?.contour_id ?? response?.data?.id;
    if (!(response?.type === 'object_added' || response?.success === true) || contourId == null) {
      return [{ error: response?.message || 'Failed to add as object' }];
    }
    return [{ contourId }];
  }
  const response = await annotationSession.addObjects(objects, options);
  const results = response?.data?.results;
  if (response?.type !== 'object_added' || response.success !== true || !Array.isArray(results)) {
    throw new Error(response?.message || 'Failed to add objects');
  }
  return results.map(toAddResult);
}

/**
 * Deletes several objects in ONE request rather than one per object: the backend
 * removes them in one transaction, records one undo step and sends one
 * OBJECT_REMOVED listing them all. One request per object took a commit and a
 * hierarchy rebuild each, which made "Discard all unreviewed" take minutes.
 *
 * @param {Array<Object>} objects - The objects to delete
 * @returns {Promise<Object|void>} The session's answer, if the request waits for one
 */
export async function deleteObjects(objects) {
  const contourIds = [...new Set((objects || []).map(getContourId).filter((id) => id != null))];
  if (contourIds.length === 0) return;
  // One object keeps the single-id form, so a backend without bulk delete still works for it.
  if (contourIds.length === 1) {
    return annotationSession.deleteObject(contourIds[0]);
  }
  return annotationSession.deleteObjects(contourIds);
}

/**
 * Sends a delete request for an object to the backend. The canvas is updated only
 * when the backend broadcasts OBJECT_REMOVED (handled by useWebSocketObjectHandler).
 *
 * @param {Object} object - The object to delete
 * @param {Function} removeObject - Unused; kept for API compatibility. Removal happens on object_removed.
 * @returns {Promise<void>}
 */
export async function deleteObject(object, removeObject) {
  if (!object) {
    throw new Error('Object is required');
  }

  const contourId = getContourId(object);

  // Delete on backend; store/canvas is updated when we receive object_removed
  await annotationSession.deleteObject(contourId);
}

