/**
 * Gives a mocked annotationSession the batch calls (addObjects, deleteObjects),
 * answered by its per-object mocks (addObject, deleteObject).
 *
 * Tests written against one request per object keep their meaning: each object
 * still goes through `addObject`, with the arguments the single-object request
 * would have had, and the batch reply is assembled from those answers the way
 * the backend assembles it. Plain functions, not vi.fn, so mock resets in a
 * test do not strip them.
 */
export function withBatchCalls(session) {
  session.addObjects = async (objects, options = {}) => {
    const results = [];
    for (const object of objects) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const response = await session.addObject(
          object.x, object.y, object.label ?? null, object.parentId ?? null,
          object.confidence ?? 1.0, object.labelId ?? null,
          { ...options, ...(object.modelClass ? { modelClass: object.modelClass } : {}) }
        );
        const contourId = response?.data?.contour_id ?? response?.data?.id;
        if (response?.data?.skipped) results.push({ skipped: true, duplicate: !!response.data.duplicate });
        else if (response && (response.type === 'object_added' || response.success) && contourId != null) {
          results.push({ contour_id: contourId });
        } else results.push({ error: response?.message || 'Not added' });
      } catch (error) {
        results.push({ error: error?.message || 'Not added' });
      }
    }
    return { type: 'object_added', success: true, data: { results } };
  };
  session.deleteObjects = async (contourIds) => {
    for (const contourId of contourIds) {
      // eslint-disable-next-line no-await-in-loop
      const response = await session.deleteObject(contourId);
      if (response && (response.success === false || response.type === 'error')) return response;
    }
    return undefined;
  };
  return session;
}

/** For a vi.mock factory: the module, with withBatchCalls applied to its default export. */
export function withBatchModule(module) {
  withBatchCalls(module.default);
  return module;
}
